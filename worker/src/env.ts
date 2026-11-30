import { z } from "zod";

// Bindings validated once at the edge; secrets are never serialized.
// GitHub-auth secrets are optional until the App ships (Q2) — the DO turns a
// missing one into a visible job failure rather than a Worker boot crash, so
// /health stays useful on a partially configured deploy.
export const envSchema = z.object({
  TELSTAR_SHARED_SECRET: z.string().min(1),
  // GitHub App webhook secret — optional until the App's webhook is pointed at
  // /webhook; the route fails closed (503) when unset, never processes.
  TELSTAR_WEBHOOK_SECRET: z.string().min(1).optional(),
  REVIEW_RUNNER: z.custom<DurableObjectNamespace>(
    (v) => typeof v === "object" && v !== null && "getByName" in v,
  ),
  DEVIN_CREDENTIALS_TOML: z.string().min(1).optional(),
  TELSTAR_APP_ID: z.string().min(1).optional(),
  TELSTAR_APP_PRIVATE_KEY: z.string().min(1).optional(),
  // Q2 fallback until the GitHub App exists — never both-primary.
  TELSTAR_GH_PAT: z.string().min(1).optional(),
  // Per-owner author policy as JSON — deployment data, kept out of the repo.
  // `{"owners": {"<owner>": {"authors": ["*"] | ["<login>", ...]}},
  //   "unlisted": "deny"}`; absent allows all (right default for a private
  // app, where an install is itself authorization).
  TELSTAR_OWNER_POLICY: z.string().min(1).optional(),
  // Model is config, not spec (PRODUCT house style).
  DEVIN_MODEL: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;
