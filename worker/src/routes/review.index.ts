import type { Context } from "hono";
import type { Env } from "../env";
import { reviewRequestSchema, runnerName } from "./review.schema";

// POST /review — after verifySignature. Validates the contract, names the
// per-PR Durable Object (single-flight), hands it the job, returns 202.
// The review itself runs in the container; this request never waits on it.
export const postReview = async (c: Context<{ Bindings: Env }>) => {
  const parsed = reviewRequestSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: "bad request", issues: parsed.error.issues }, 400);
  const stub = c.env.REVIEW_RUNNER.get(c.env.REVIEW_RUNNER.idFromName(runnerName(parsed.data)));
  const res = await stub.fetch("https://do/job", {
    method: "POST",
    body: JSON.stringify(parsed.data),
  });
  // 202 whatever the DO answered — its own status is reported PR-side via /done.
  return c.json({ accepted: true, runner: res.status }, 202);
};
