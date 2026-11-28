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
