// Zero-dependency job listener inside the container (PID 1 via entrypoint).
//
// Contract with the DO (worker/src/review-runner.ts):
//   POST /job    → 200 NDJSON stream: {accepted} {heartbeat}* {done} — the DO
//                  holds the response open for the whole run; heartbeats are
//                  the container progress signal that renews its deadlines.
//   GET /status  → in-memory job snapshot; the DO's alarm polls this after a
//                  dropped stream or DO eviction (reconciliation path).
//   GET /health  → readiness probe for the DO's post-start() wait.
//
// Secrets arrive only via ctx.container.start({env}) — never in the job body.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

import { modelArgs } from "./argv.mjs";
import { loadModels } from "./config.mjs";

const PORT = Number(process.env.PORT ?? 8080);
const HOME = process.env.HOME ?? "/home/node";
const WORK_ROOT = process.env.TELSTAR_WORK_ROOT ?? "/tmp/telstar";
const HEARTBEAT_MS = Number(process.env.TELSTAR_HEARTBEAT_MS ?? 15_000);
const JOB_TIMEOUT_MS = Number(process.env.TELSTAR_JOB_TIMEOUT_MS ?? 55 * 60_000);
const GIT_TIMEOUT_MS = Number(process.env.TELSTAR_GIT_TIMEOUT_MS ?? 120_000);
const MAX_BODY = 64 * 1024;
const DEVIN_BIN = process.env.DEVIN_BIN ?? "devin";
const DEVIN_MODEL = process.env.DEVIN_MODEL;
const DEVIN_PERMISSION_MODE = process.env.DEVIN_PERMISSION_MODE ?? "dangerous";
const DEVIN_EXTRA_ARGS = (process.env.DEVIN_EXTRA_ARGS ?? "").split(" ").filter(Boolean);
const BOT_LOGIN = process.env.TELSTAR_BOT_LOGIN ?? "telstar-review[bot]";
// TODO(integration): plugin epic ships the review prompt file at this path.
const PROMPT_FILE = process.env.TELSTAR_PROMPT_FILE ?? join(HOME, ".config/telstar/review-prompt.md");

const EVENTS = new Set(["opened", "reopened", "synchronize", "ready_for_review", "command"]);
const COMMANDS = new Set(["review", "full-review", "describe"]);
// Model allowlist — same shared/telstar.json the Worker enforces; config.mjs
// falls back to its embedded copy when the file is absent or unparseable.
const MODELS = loadModels(join(HOME, ".config/telstar/telstar.json"), (m) =>
  process.stderr.write(`${m}\n`),
);

// The last job stays queryable after the stream drops — the DO reconciles
// through /status. One job at a time; the DO supersedes by destroying us.
let current = null;

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let overflow = false;
    req.on("data", (chunk) => {
      // Past the cap: drain without buffering — destroying the socket here
      // would take the 413 response down with it.
      if (overflow) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        overflow = true;
        chunks.length = 0;
        reject(new Error("body too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const validateJob = (v) => {
  if (typeof v !== "object" || v === null) return "body must be an object";
  if (typeof v.owner !== "string" || !v.owner) return "owner required";
  if (typeof v.repo !== "string" || !v.repo) return "repo required";
  if (!Number.isInteger(v.pr_number) || v.pr_number <= 0) return "pr_number must be a positive int";
  if (typeof v.head_sha !== "string" || !/^[0-9a-f]{7,64}$/i.test(v.head_sha))
    return "head_sha must be a 7-64 char hex SHA";
  if (!EVENTS.has(v.event)) return "unknown event";
  if (v.command !== undefined && !COMMANDS.has(v.command)) return "unknown command";
  if (v.model !== undefined && !MODELS.has(v.model)) return "model must be a free swe-2-1 variant";
  if (v.job_id !== undefined && typeof v.job_id !== "string") return "job_id must be a string";
  return null;
};

const sanitize = (s) => s.replace(/[^A-Za-z0-9._-]+/g, "--");

const run = (argv, { cwd, timeoutMs }) =>
  new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), { cwd });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      const s = d.toString();
      process.stdout.write(s);
      out += s;
    });
    child.stderr.on("data", (d) => {
      const s = d.toString();
      process.stderr.write(s);
      err += s;
    });
    const killer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code, signal) => {
      clearTimeout(killer);
      resolve({ code, signal, out, err });
    });
    child.on("error", (e) => {
      clearTimeout(killer);
      resolve({ code: -1, signal: null, out, err: `${err}${e.message}` });
    });
  });

const must = async (argv, cwd, label) => {
  const r = await run(argv, { cwd, timeoutMs: GIT_TIMEOUT_MS });
  if (r.code !== 0) throw new Error(`${label} failed (${r.code}): ${r.err.trim().slice(0, 400)}`);
  return r.out.trim();
};

const MODE_TEXT = {
  review: `INCREMENTAL review — cover commits since the last review by ${BOT_LOGIN} on this PR (gh pr view --json reviews); fall back to a full review if there is none.`,
  "full-review": "FULL review — examine the entire diff.",
  describe:
    "Post ONE pull-request comment (not a review) containing a suggested PR title and a walkthrough summary of the changeset; print COMMENT_URL=<url> when done and skip every review step below.",
};

const buildPrompt = (job, workdir) => {
  const mode = MODE_TEXT[job.command ?? "review"] ?? MODE_TEXT.review;
  const template = existsSync(PROMPT_FILE) ? readFileSync(PROMPT_FILE, "utf8") : null;
  const vars = {
    owner: job.owner,
    repo: job.repo,
    pr_number: String(job.pr_number),
    head_sha: job.head_sha,
    event: job.event,
    command: job.command ?? "review",
    mode,
    workdir,
    bot_login: BOT_LOGIN,
  };
  if (template) return template.replace(/\{([a-z_]+)\}/g, (m, k) => vars[k] ?? m);
  return `You are telstar, an automated PR review agent inside a container.

Review ${job.owner}/${job.repo} pull request #${job.pr_number} at ${job.head_sha} (event: ${job.event}, command: ${vars.command}).

Rules:
- The checkout at ${workdir} is already at ${job.head_sha} — confirm with: git rev-parse HEAD
- Read the diff with: gh pr diff ${job.pr_number} --repo ${job.owner}/${job.repo}
- ${mode}
${job.event === "command" ? "" : `- If a review by ${BOT_LOGIN} already exists for head SHA ${job.head_sha} (gh pr view --json reviews), do not post again — dedup is enforced at the GitHub side. (Explicit /telstar commands always run.)\n`}- Post exactly one COMMENT review via the GitHub Reviews API (gh api repos/${job.owner}/${job.repo}/pulls/${job.pr_number}/reviews -f event=COMMENT ...): a walkthrough summary body plus inline comments on valid diff lines where warranted. Put a severity label (High/Medium/Low) on every inline comment and use suggestion blocks when the fix is concrete. An empty-findings review is still submitted — silence reads as failure.
- Do not APPROVE or REQUEST_CHANGES. Do not push commits. Do not edit the PR itself.
- When done, print the review URL on one line as REVIEW_URL=<url>.
`;
};

// Checkout pins to the PR head: pull/N/head resolves fork heads too, and the
// rev-parse guard proves the worktree IS head_sha — no confused-deputy.
const checkout = async (job, workdir) => {
  mkdirSync(workdir, { recursive: true });
  await must(
    ["gh", "repo", "clone", `${job.owner}/${job.repo}`, workdir, "--", "--depth=1"],
    workdir,
    "clone",
  );
  await must(
    ["git", "fetch", "--depth=1", "origin", `pull/${job.pr_number}/head`],
    workdir,
    "fetch pr head",
  );
  await must(["git", "checkout", "--detach", "FETCH_HEAD"], workdir, "checkout");
  const head = (await must(["git", "rev-parse", "HEAD"], workdir, "rev-parse")).toLowerCase();
  if (!head.startsWith(job.head_sha.toLowerCase()))
    throw new Error(`checkout mismatch: wanted ${job.head_sha}, got ${head}`);
};

const extractUrl = (text) =>
  text.match(/REVIEW_URL=(\S+)/)?.[1] ??
  text.match(/COMMENT_URL=(\S+)/)?.[1] ??
  text.match(/https:\/\/github\.com\/[^\s)]+#(pullrequestreview|discussion_r|issuecomment)-\d+/)?.[0] ??
  null;

const runJob = async (job, current) => {
  const workdir = join(WORK_ROOT, sanitize(`${job.owner}--${job.repo}--${job.pr_number}`));
  rmSync(workdir, { recursive: true, force: true });
  await checkout(job, workdir);
  const promptPath = join(WORK_ROOT, `prompt-${sanitize(job.job_id)}.md`);
  const prompt = buildPrompt(job, workdir);
  writeFileSync(promptPath, prompt, { mode: 0o600 }); // kept for post-mortem
  const argv = [
    DEVIN_BIN,
    "-p",
    prompt,
    "--respect-workspace-trust",
    "false",
    "--permission-mode",
    DEVIN_PERMISSION_MODE,
    ...modelArgs(job, DEVIN_MODEL),
    ...DEVIN_EXTRA_ARGS,
  ];
  const r = await run(argv, { cwd: workdir, timeoutMs: JOB_TIMEOUT_MS });
  current.tail = r.out.slice(-65536);
  return { code: r.code ?? -1, url: extractUrl(r.out) };
};

const snapshot = () =>
  current && {
    job_id: current.job.job_id,
    head_sha: current.job.head_sha,
    state: current.state,
    started_at: current.started_at,
    last_progress_at: current.last_progress_at,
    exit_code: current.exit_code,
    review_url: current.review_url,
    error: current.error,
  };

const startJob = async (job, res) => {
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  const send = (obj) => {
    if (!res.destroyed && res.writable) res.write(`${JSON.stringify(obj)}\n`);
  };
  current = {
    job,
    state: "running",
    started_at: Date.now(),
    last_progress_at: Date.now(),
    exit_code: null,
    review_url: null,
    error: null,
    tail: "",
  };
  // If the DO (or its eviction) drops the stream, the job still runs to
  // completion and stays answerable via /status — 'close' is not an abort.
  send({ type: "accepted", job_id: job.job_id });
  const heartbeat = setInterval(() => {
    if (current?.state === "running") {
      current.last_progress_at = Date.now();
      send({ type: "heartbeat", ts: current.last_progress_at });
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();
  try {
    const { code, url } = await runJob(job, current);
    current.state = code === 0 ? "done" : "failed";
    current.exit_code = code;
    current.review_url = url;
  } catch (e) {
    current.state = "failed";
    current.exit_code = -1;
    current.error = String(e?.message ?? e).slice(0, 500);
  } finally {
    clearInterval(heartbeat);
    current.last_progress_at = Date.now();
    send({
      type: "done",
      exit_code: current.exit_code ?? -1,
      review_url: current.review_url,
      error: current.error,
    });
    res.end();
  }
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://container");
  if (req.method === "GET" && url.pathname === "/health")
    return json(res, 200, { ok: true, busy: current?.state === "running" });
  if (req.method === "GET" && url.pathname === "/status") return json(res, 200, { job: snapshot() });
  if (req.method === "POST" && url.pathname === "/job") {
    const raw = await readBody(req).catch((e) => {
      json(res, 413, { error: e.message });
      return null;
    });
    if (raw === null) return;
    const body = (() => {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })();
    if (body === null) return json(res, 400, { error: "invalid json" });
    const invalid = validateJob(body);
    if (invalid) return json(res, 400, { error: invalid });
    if (current?.state === "running") return json(res, 409, { error: "busy" });
    body.job_id ??= `${body.owner}/${body.repo}#${body.pr_number}@${body.head_sha.slice(0, 7)}`;
    return startJob(body, res);
  }
  return json(res, 404, { error: "not found" });
}).listen(PORT, () => process.stdout.write(`telstar listener on :${PORT}\n`));
