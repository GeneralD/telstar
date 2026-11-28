import { z } from "zod";

// The ONE relay contract — the reusable workflow's POST body. The container
// job payload derives from it; both sides follow this schema (PRODUCT.md).
// owner/repo/head_sha feed the DO name, gh CLI args, and git refs, so their
// shapes are bounded to what GitHub actually allows.
export const reviewRequestSchema = z.object({
  owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/),
  repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  pr_number: z.number().int().positive().finite(),
  head_sha: z.string().regex(/^[0-9a-f]{7,64}$/i),
  event: z.enum(["opened", "reopened", "synchronize", "ready_for_review", "command"]),
  command: z.enum(["review", "full-review", "describe"]).optional(),
});

export type ReviewRequest = z.infer<typeof reviewRequestSchema>;

// Named-DO single-flight key: one instance per PR. New SHA on the same PR
// lands in the same DO, which serializes/rejects per the job contract (Q4).
export const runnerName = ({ owner, repo, pr_number }: ReviewRequest) =>
  `${owner}/${repo}#${pr_number}`;
