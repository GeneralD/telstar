import { z } from "zod";

import telstarConfig from "../../../shared/telstar.json";

// The ONE relay contract — the reusable workflow's POST body. The container
// job payload derives from it; both sides follow this schema (PRODUCT.md).
// owner/repo/head_sha feed the DO name, gh CLI args, and git refs, so their
// shapes are bounded to what GitHub actually allows.
// Model allowlist lives in shared/telstar.json — config, not logic
// (PRODUCT.md: free is an account fact, treat it as config). The container
// reads the same file copied into ~/.config/telstar/, so both gates stay in
// sync by construction. Values outside it are rejected so a caller can't
// silently spend on paid models or pick something the plugin env lacks.
export const FREE_MODELS = telstarConfig.models as [string, ...string[]];

// The catalog's first entry is the canonical free floor — passed to the
// container whenever neither the job body nor the worker secret names a
// model. Omitting --model entirely leaves the choice to devin's own CLI
// default, which is Cognition's to change and mostly billed.
export const DEFAULT_MODEL = FREE_MODELS[0];

export const reviewRequestSchema = z.object({
  owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/),
  repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  pr_number: z.number().int().positive().finite(),
  head_sha: z.string().regex(/^[0-9a-f]{7,64}$/i),
  event: z.enum(["opened", "reopened", "synchronize", "ready_for_review", "command"]),
  command: z.enum(["review", "full-review", "describe"]).optional(),
  model: z.enum(FREE_MODELS).optional(),
  // Webhook dedup keys — X-GitHub-Delivery GUID plus a hash of the signed
  // payload body. The GUID sits outside the body HMAC, so a captured signed
  // body replayed under a fresh GUID needs the fingerprint to catch it.
  // Optional so the Actions caller needs no change; the DO only dedups
  // when present.
  delivery: z.string().min(1).max(80).optional(),
  fingerprint: z.string().min(1).max(128).optional(),
});

export type ReviewRequest = z.infer<typeof reviewRequestSchema>;

// Named-DO single-flight key: one instance per PR. New SHA on the same PR
// lands in the same DO, which serializes/rejects per the job contract (Q4).
// The v2 prefix abandons v1 DOs wholesale: a DO wedged inside the pre-v2
// acceptJob (slow work serialized in blockConcurrencyWhile) stays wedged
// after deploy, and no new code can unstick it from outside — a fresh name
// is the only guaranteed recovery. Idle v1 DOs cost nothing.
export const runnerName = ({ owner, repo, pr_number }: ReviewRequest) =>
  `v2/${owner}/${repo}#${pr_number}`;
