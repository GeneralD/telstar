import { createMiddleware } from "hono/factory";
import type { Env } from "../env";
import { bytesEqual, encode, hexDecode } from "../lib/bytes";

// HMAC contract (owner: this file). Caller sends:
//   X-Telstar-Timestamp: <unix seconds>
//   X-Telstar-Signature: sha256=<hex hmac-sha256 of `${timestamp}.${rawBody}` keyed by TELSTAR_SHARED_SECRET>
// Rejects: missing/!sha256= signature, stale timestamp (>5min), wrong mac.
const SKEW_SECONDS = 300;

const expectedMac = (secret: string, payload: string) =>
  crypto.subtle
    .importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, encode(payload)));

export const verifySignature = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const secret = c.env.TELSTAR_SHARED_SECRET;
  if (!secret) return c.json({ error: "misconfigured" }, 500);
  const timestamp = c.req.header("X-Telstar-Timestamp") ?? "";
  const signature = c.req.header("X-Telstar-Signature") ?? "";
  if (!signature.startsWith("sha256=")) return c.json({ error: "bad signature" }, 401);
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > SKEW_SECONDS)
    return c.json({ error: "stale" }, 401);
  const raw = await c.req.raw.clone().text();
  const [mac, provided] = await Promise.all([
    expectedMac(secret, `${timestamp}.${raw}`),
    Promise.resolve(hexDecode(signature.slice("sha256=".length))),
  ]);
  // Timing-safe compare on raw bytes — never early-exits on a prefix match.
  if (!provided || !bytesEqual(provided, new Uint8Array(mac)))
    return c.json({ error: "bad signature" }, 401);
  await next();
});
