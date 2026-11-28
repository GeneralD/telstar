import { z } from "zod";

// The ONE relay contract — the reusable workflow's POST body. The container
// job payload derives from it; both sides follow this schema (PRODUCT.md).
export const reviewRequestSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  pr_number: z.number().int().positive().finite(),
  head_sha: z.string().min(7).max(64),
  event: z.enum(["opened", "reopened", "synchronize", "ready_for_review", "command"]),
  command: z.enum(["review", "full-review", "describe"]).optional(),
});

export type ReviewRequest = z.infer<typeof reviewRequestSchema>;

// Named-DO single-flight key: one instance per PR. New SHA on the same PR
// lands in the same DO, which serializes/rejects per the job contract (Q4).
export const runnerName = ({ owner, repo, pr_number }: ReviewRequest) =>
  `${owner}/${repo}#${pr_number}`;
