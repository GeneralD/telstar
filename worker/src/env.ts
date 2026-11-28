import { z } from "zod";

// Bindings validated once at the edge; secrets are never serialized.
export const envSchema = z.object({
  TELSTAR_SHARED_SECRET: z.string().min(1),
  REVIEW_RUNNER: z.custom<DurableObjectNamespace>(
    (v) => typeof v === "object" && v !== null && "idFromName" in v,
  ),
  GH_APP_ID: z.string().min(1).optional(),
  GH_APP_PRIVATE_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;
