import type { Context } from "hono";
import type { Env } from "../env";
import { reviewRequestSchema, runnerName } from "./review.schema";

// POST /review — after verifySignature. Validates the contract, names the
// per-PR Durable Object (single-flight), hands it the job, relays its
// answer. The review itself runs in the container; this never waits on it.
export const postReview = async (c: Context<{ Bindings: Env }>) => {
  const parsed = reviewRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad request", issues: parsed.error.issues }, 400);
  const stub = c.env.REVIEW_RUNNER.getByName(runnerName(parsed.data));
  const res = await stub.fetch("https://review-runner/job", {
    method: "POST",
    body: JSON.stringify(parsed.data),
  });
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
};
