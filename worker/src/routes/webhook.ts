import type { Context } from "hono";
import { z } from "zod";
import type { WebhookEnv } from "../middlewares/verify-webhook-signature";
import { getPr, GitHubApiError } from "../lib/github-app";
import { sha256Hex } from "../lib/bytes";
import { runnerName } from "./review.schema";

// POST /webhook — after verifyWebhookSignature. Maps GitHub App deliveries
// (pull_request + issue_comment) onto the same ReviewRequest the Actions
// caller POSTs, and into the same per-PR DO. This is the trigger that makes
// onboarding "install the app" — no workflow file, no secrets in consumers.
//
// Gate order is the cost model: everything dropped here costs a JSON parse;
// a dispatch mints a token and starts a billed container. Signed-but-ignored
// answers 200 {status:"ignored"} so GitHub never retries them.

type Ctx = Context<WebhookEnv>;

const commandOf = (body: string): "review" | "full-review" | null => {
  for (const word of ["/telstar", "@telstar-review", "@telstar"]) {
    if (body.startsWith(`${word} full review`)) return "full-review";
    if (body.startsWith(`${word} review`)) return "review";
  }
  return null;
};

// Per-owner author policy from the TELSTAR_OWNER_POLICY secret (JSON) —
// deployment data, so it must not live in the repo: owner names are
// deployment facts, and a checked-in map would both leak them and break
// every OSS clone until edited. Absent env → allow all, which stays the
// right default for a private app (an install is itself authorization).
// "unlisted": "deny" is the setting for a PUBLIC app: any account can
// install one, and signed events from foreign repos would otherwise
// dispatch billed containers.
// .strict() matters: without it a typo'd top-level key ("unllisted") is
// stripped and unlisted silently defaults to "allow", disabling the
// deny-by-default gate a public app depends on.
const ownerPolicySchema = z
  .object({
    owners: z
      .record(z.string(), z.object({ authors: z.array(z.string()) }).strict())
      .default({}),
    unlisted: z.enum(["allow", "deny"]).default("allow"),
  })
  .strict();

const ownerPolicy = (c: Ctx) => {
  const raw = c.env.TELSTAR_OWNER_POLICY;
  if (!raw) return { owners: new Map<string, Set<string>>(), unlisted: "allow" as const };
  try {
    const parsed = ownerPolicySchema.parse(JSON.parse(raw));
    return {
      owners: new Map(
        Object.entries(parsed.owners).map(
          ([k, v]) => [k.toLowerCase(), new Set(v.authors.map((a) => a.toLowerCase()))] as const,
        ),
      ),
      unlisted: parsed.unlisted,
    };
  } catch {
    // Fail closed: a malformed policy is a deploy bug, and dropping every
    // dispatch is the cheap direction to be wrong in. Warn so the outage
    // (reviews silently never arriving) is visible in observability — a
    // static message only, since a zod path can carry owner names out of
    // the deployment policy into Worker logs.
    console.warn("telstar: TELSTAR_OWNER_POLICY malformed — denying all dispatches");
    return { owners: new Map<string, Set<string>>(), unlisted: "deny" as const };
  }
};

const authorAllowed = (c: Ctx, owner: string, author: string): boolean => {
  const { owners, unlisted } = ownerPolicy(c);
  const authors = owners.get(owner.toLowerCase());
  if (!authors) return unlisted === "allow";
  return authors.has("*") || authors.has(author.toLowerCase());
};

// Command spend gate: the webhook signature proves the comment came from
// GitHub, not that the commenter may spend the review budget — on a public
// repo any passerby could repeat `/telstar review`, and commands bypass the
// same-head skip. Restrict to associations GitHub attests: the repo owner,
// org members, and invited collaborators.
const SPENDERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const ignored = (reason: string) => ({ status: "ignored", reason });

const repoCoords = (payload: unknown) =>
  z
    .object({
      repository: z.object({
        name: z.string(),
        owner: z.object({ login: z.string() }),
      }),
    })
    .safeParse(payload);

const pullRequestSchema = z.object({
  action: z.enum(["opened", "reopened", "synchronize", "ready_for_review"]),
  pull_request: z.object({
    number: z.number().int().positive(),
    draft: z.boolean(),
    author_association: z.string().default("NONE"),
    user: z.object({ login: z.string(), type: z.string() }),
    head: z.object({ sha: z.string() }),
  }),
});

const issueCommentSchema = z.object({
  action: z.literal("created"),
  issue: z.object({
    number: z.number().int().positive(),
    pull_request: z.object({ url: z.string() }).optional(),
  }),
  comment: z.object({
    body: z.string().max(65_536),
    author_association: z.string().default("NONE"),
    user: z.object({ login: z.string(), type: z.string() }),
  }),
});

const withDelivery = <T extends object>(req: T, delivery: string, fingerprint: string) => ({
  ...req,
  ...(delivery ? { delivery } : {}),
  ...(fingerprint ? { fingerprint } : {}),
});

const dispatch = (c: Ctx, req: Parameters<typeof runnerName>[0]) =>
  c.env.REVIEW_RUNNER.getByName(runnerName(req)).fetch("https://review-runner/job", {
    method: "POST",
    body: JSON.stringify(req),
  });

const relay = (res: Response) =>
  new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });

const onPullRequest = async (c: Ctx, payload: unknown, delivery: string, fingerprint: string) => {
  const repo = repoCoords(payload);
  const parsed = pullRequestSchema.safeParse(payload);
  if (!repo.success || !parsed.success) return c.json(ignored("unrecognized payload"), 200);
  const pr = parsed.data.pull_request;
  if (pr.draft) return c.json(ignored("draft"), 200);
  if (pr.user.type === "Bot") return c.json(ignored("bot"), 200);
  // Same spend gate as commands: on a public repo any passerby can open a
  // fork PR, and a signed delivery only proves the event is real. The
  // Actions path never had this hole because forks get no secrets.
  if (!SPENDERS.has(pr.author_association))
    return c.json(ignored("author cannot spend"), 200);
  const { name: repoName, owner } = repo.data.repository;
  if (!authorAllowed(c, owner.login, pr.user.login)) return c.json(ignored("author policy"), 200);
  // No live-head lookup here: route-level freshness is TOCTOU — the
  // authoritative stale/draft check runs inside the runner's serialized
  // admission, next to the supersede decision it protects.
  return relay(
    await dispatch(
      c,
      withDelivery(
        {
          owner: owner.login,
          repo: repoName,
          pr_number: pr.number,
          head_sha: pr.head.sha,
          event: parsed.data.action,
        },
        delivery,
        fingerprint,
      ),
    ),
  );
};

const onIssueComment = async (c: Ctx, payload: unknown, delivery: string, fingerprint: string) => {
  const repo = repoCoords(payload);
  const parsed = issueCommentSchema.safeParse(payload);
  if (!repo.success || !parsed.success) return c.json(ignored("unrecognized payload"), 200);
  const { issue, comment } = parsed.data;
  if (!issue.pull_request) return c.json(ignored("not a PR comment"), 200);
  if (comment.user.type === "Bot") return c.json(ignored("bot"), 200);
  const command = commandOf(comment.body);
  if (!command) return c.json(ignored("no command"), 200);
  if (!SPENDERS.has(comment.author_association))
    return c.json(ignored("commenter cannot spend"), 200);
  const { name: repoName, owner } = repo.data.repository;
  // Comment payloads carry no head SHA or PR author — resolve the PR. The
  // API call is gated behind signature + command-match + association, so it
  // cannot be induced cheaply. Drafts pass: an explicit command is explicit.
  const pr = await getPr(c.env, owner.login, repoName, issue.number).catch((err) => {
    if (!(err instanceof GitHubApiError)) throw err;
    return null;
  });
  if (!pr) return c.json({ error: "upstream" }, 502);
  if (pr.state !== "open") return c.json(ignored("pr closed"), 200);
  if (pr.author_type === "Bot") return c.json(ignored("bot"), 200);
  if (!authorAllowed(c, owner.login, pr.author)) return c.json(ignored("author policy"), 200);
  return relay(
    await dispatch(
      c,
      withDelivery(
        {
          owner: owner.login,
          repo: repoName,
          pr_number: issue.number,
          head_sha: pr.head_sha,
          event: "command",
          command,
        },
        delivery,
        fingerprint,
      ),
    ),
  );
};

export const postWebhook = async (c: Ctx): Promise<Response> => {
  const event = c.req.header("X-GitHub-Event") ?? "";
  const delivery = c.req.header("X-GitHub-Delivery") ?? "";
  // The signature middleware already read the stream; it hands the verified
  // bytes over via context vars.
  const raw = c.get("webhookRawBody");
  if (!raw) return c.json({ error: "internal" }, 500);
  const text = new TextDecoder().decode(raw);
  // The delivery GUID is outside the body HMAC — dedup the signed bytes
  // themselves so a captured body replayed under a fresh GUID still drops.
  const fingerprint = await sha256Hex(text);
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return c.json(ignored("malformed json"), 200);
  }
  if (event === "pull_request") return onPullRequest(c, payload, delivery, fingerprint);
  if (event === "issue_comment") return onIssueComment(c, payload, delivery, fingerprint);
  // ping, installation*, everything else the App may subscribe to later.
  return c.json(ignored(`event ${event || "unknown"}`), 200);
};
