import { createMiddleware } from "hono/factory";
import type { Env } from "../env";

// HMAC contract (owner: this file). Caller sends:
//   X-Telstar-Timestamp: <unix seconds>
//   X-Telstar-Signature: sha256=<hex hmac-sha256 of `${timestamp}.${rawBody}` keyed by TELSTAR_SHARED_SECRET>
// Rejects: missing/!sha256= signature, stale timestamp (>5min), wrong mac.
const SKEW_SECONDS = 300;

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Constant-time-ish equality on equal-length hex strings.
const macEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  return a.split("").reduce((acc, ch, i) => acc | (ch.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
};

const expected = async (secret: string, payload: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
};

export const verifySignature = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const timestamp = c.req.header("X-Telstar-Timestamp") ?? "";
  const signature = c.req.header("X-Telstar-Signature") ?? "";
  if (!signature.startsWith("sha256=")) return c.json({ error: "bad signature" }, 401);
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > SKEW_SECONDS)
    return c.json({ error: "stale" }, 401);
  const raw = await c.req.raw.clone().text();
  const mac = await expected(c.env.TELSTAR_SHARED_SECRET, `${timestamp}.${raw}`);
  if (!macEqual(signature.slice("sha256=".length), mac)) return c.json({ error: "bad signature" }, 401);
  await next();
});
