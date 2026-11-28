import { createMiddleware } from "hono/factory";
import type { Env } from "../env";
import { bytesEqual, encode, hexDecode } from "../lib/bytes";

// GitHub webhook contract (owner: this file). GitHub signs the raw body:
//   X-Hub-Signature-256: sha256=<hex hmac-sha256 of rawBody keyed by the App's webhook secret>
// Unlike the caller HMAC there is no timestamp — replay is bounded by the
// per-PR DO's delivery-GUID dedup, so the bound lives where the state lives.
// NOTHING is parsed or dispatched before the MAC verifies: the endpoint is
// public, and an accepted job mints a token and starts a billed container.
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const verifyWebhookSignature = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const secret = c.env.TELSTAR_WEBHOOK_SECRET;
  if (!secret) return c.json({ error: "misconfigured" }, 503);
  const signature = c.req.header("X-Hub-Signature-256") ?? "";
  if (!signature.startsWith("sha256=")) return c.json({ error: "bad signature" }, 401);
  const declared = Number(c.req.header("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return c.json({ error: "payload too large" }, 413);
  const raw = await c.req.raw.clone().text();
  if (raw.length > MAX_BODY_BYTES) return c.json({ error: "payload too large" }, 413);
  const [mac, provided] = await Promise.all([
    crypto.subtle
      .importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
      .then((key) => crypto.subtle.sign("HMAC", key, encode(raw))),
    Promise.resolve(hexDecode(signature.slice("sha256=".length))),
  ]);
  if (!provided || !bytesEqual(provided, new Uint8Array(mac)))
    return c.json({ error: "bad signature" }, 401);
  await next();
});
