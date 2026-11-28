import type { Context } from "hono";
import { z } from "zod";
import type { Env } from "../env";
import telstarConfig from "../../../shared/telstar.json";
import { getPr, GitHubApiError } from "../lib/github-app";
import { runnerName } from "./review.schema";

// POST /webhook — after verifyWebhookSignature. Maps GitHub App deliveries
// (pull_request + issue_comment) onto the same ReviewRequest the Actions
// caller POSTs, and into the same per-PR DO. This is the trigger that makes
// onboarding "install the app" — no workflow file, no secrets in consumers.
//
// Gate order is the cost model: everything dropped here costs a JSON parse;
// a dispatch mints a token and starts a billed container. Signed-but-ignored
// answers 200 {status:"ignored"} so GitHub never retries them.

const commandOf = (body: string): "review" | "full-review" | null => {
  for (const word of ["/telstar", "@telstar-review", "@telstar"]) {
    if (body.startsWith(`${word} full review`)) return "full-review";
    if (body.startsWith(`${word} review`)) return "review";
  }
  return null;
};

// Per-owner author policy from shared/telstar.json — worker-side config, so
// no file lands in consumer repos. An owner absent from the map reviews
// every PR author; a listed owner reviews only the named logins. Lookups
// are case-insensitive (GitHub logins are).
const OWNERS = telstarConfig.owners as Record<string, { authors: string[] }>;
const authorAllowed = (owner: string, author: string): boolean => {
  const policy = OWNERS[owner.toLowerCase()];
  if (!policy) return true;
  return policy.authors.some((a) => a.toLowerCase() === author.toLowerCase());
};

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
    user: z.object({ login: z.string(), type: z.string() }),
  }),
});

const withDelivery = <T extends object>(req: T, delivery: string) =>
  delivery ? { ...req, delivery } : req;

const dispatch = (c: Context<{ Bindings: Env }>, req: Parameters<typeof runnerName>[0]) =>
  c.env.REVIEW_RUNNER.getByName(runnerName(req)).fetch("https://review-runner/job", {
    method: "POST",
    body: JSON.stringify(req),
  });

const onPullRequest = async (c: Context<{ Bindings: Env }>, payload: unknown, delivery: string) => {
  const repo = repoCoords(payload);
  const parsed = pullRequestSchema.safeParse(payload);
  if (!repo.success || !parsed.success) return c.json(ignored("unrecognized payload"), 200);
  const pr = parsed.data.pull_request;
  if (pr.draft) return c.json(ignored("draft"), 200);
  if (pr.user.type === "Bot") return c.json(ignored("bot"), 200);
  const { name: repoName, owner } = repo.data.repository;
  if (!authorAllowed(owner.login, pr.user.login)) return c.json(ignored("author policy"), 200);
  const res = await dispatch(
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
    ),
  );
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
};

const onIssueComment = async (c: Context<{ Bindings: Env }>, payload: unknown, delivery: string) => {
  const repo = repoCoords(payload);
  const parsed = issueCommentSchema.safeParse(payload);
  if (!repo.success || !parsed.success) return c.json(ignored("unrecognized payload"), 200);
  const { issue, comment } = parsed.data;
  if (!issue.pull_request) return c.json(ignored("not a PR comment"), 200);
  if (comment.user.type === "Bot") return c.json(ignored("bot"), 200);
  const command = commandOf(comment.body);
  if (!command) return c.json(ignored("no command"), 200);
  const { name: repoName, owner } = repo.data.repository;
  // Comment payloads carry no head SHA or PR author — resolve the PR. The
  // API call is gated behind signature + command-match, so it cannot be
  // induced cheaply. Drafts pass: an explicit command is explicit (docs).
  const pr = await getPr(c.env, owner.login, repoName, issue.number).catch((err) => {
    if (!(err instanceof GitHubApiError)) throw err;
    return null;
  });
  if (!pr) return c.json({ error: "upstream" }, 502);
  if (pr.state !== "open") return c.json(ignored("pr closed"), 200);
  if (pr.author_type === "Bot") return c.json(ignored("bot"), 200);
  if (!authorAllowed(owner.login, pr.author)) return c.json(ignored("author policy"), 200);
  const res = await dispatch(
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
    ),
  );
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
};

export const postWebhook = async (c: Context<{ Bindings: Env }>) => {
  const event = c.req.header("X-GitHub-Event") ?? "";
  const delivery = c.req.header("X-GitHub-Delivery") ?? "";
  const payload = await c.req.json().catch(() => null);
  if (event === "pull_request") return onPullRequest(c, payload, delivery);
  if (event === "issue_comment") return onIssueComment(c, payload, delivery);
  // ping, installation*, everything else the App may subscribe to later.
  return c.json(ignored(`event ${event || "unknown"}`), 200);
};
