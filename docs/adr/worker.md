# ADR: worker

- recommended: `w3cj/hono-open-api-starter` @ `cloudflare` branch (confidence: medium)
- runner-up: `honojs/examples` (durable-objects)

Adopt Hono over a plain fetch handler — ~12kB buys typed `c.env` bindings
and `createMiddleware` composability for the auth → dedup →
resolve-container chain. Adopt the starter's app skeleton —
`src/lib/create-app.ts` factory (`notFound`/`onError`), `src/env.ts`
zod-validated bindings (fail fast, secret never serialized),
`src/middlewares/` slot — and deliberately amputate its
zod-openapi/Drizzle/Scalar/pino payload. Three middlewares:
`verify-signature` (HMAC, timing-safe) → `dedup` → `resolve-container`
(DO-example pattern). The handler forwards to the container and returns
202 without holding the request.

- reference paths:
  app factory: `w3cj/hono-open-api-starter/src/lib/create-app.ts` @cloudflare
  env: `w3cj/hono-open-api-starter/src/env.ts` + `env-runtime.ts` @cloudflare
  middleware slot: `w3cj/hono-open-api-starter/src/middlewares/` @cloudflare
  DO pattern: `honojs/examples/durable-objects/src/index.ts` + `durable-objects/wrangler.toml`
- Skip: zod-openapi + Scalar docs, Drizzle/D1 + better-auth + payments,
  controllers/services/models layering, rate limiting beyond dedup.

## Decisions (implemented)

- HMAC edge auth: `X-Telstar-Timestamp` + `X-Telstar-Signature: sha256=<hex>`
  over `${timestamp}.${rawBody}` keyed by `TELSTAR_SHARED_SECRET`; 300s skew
  window; local constant-time `bytesEqual` compare (no `timingSafeEqual` in
  WebCrypto typings).
- Per-PR Durable Object named `{owner}/{repo}#{pr}`: same-SHA retry →
  `duplicate`; new SHA → `supersede` (old job failed, container destroyed).
  A duplicate drops silently for automatic events (the webhook AND the
  Actions caller both route the same PR event, so one duplicate is
  structural, not a user action); the PR note posts only when an explicit
  comment command hits it.
- Inactivity design (#7): listener NDJSON heartbeats renew
  `setInactivityTimeout` (15m floor) while the DO is alive; a 60s storage
  alarm re-wakes an evicted DO which reconciles via GET /status; staleness
  cutoff 20m (long test commands need headroom); hard ceiling 50m — under
  the 1h installation-token lifetime
  (2m post-done warm window; warm reuse only when the current token
  outlives the 50m ceiling plus a 5m margin — a PAT never expires).
- GitHub App `telstar-review` (bot login `telstar-review[bot]`): the key is
  PKCS#8-only — GitHub's PKCS#1 `BEGIN RSA PRIVATE KEY` is rejected with the
  conversion hint `openssl pkcs8 -topk8 -nocrypt -in key.pem -out key.pkcs8.pem`.
