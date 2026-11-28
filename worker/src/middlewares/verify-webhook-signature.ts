import { createMiddleware } from "hono/factory";
import type { Env } from "../env";
import { bytesEqual, encode, hexDecode } from "../lib/bytes";

// GitHub webhook contract (owner: this file). GitHub signs the raw body:
//   X-Hub-Signature-256: sha256=<hex hmac-sha256 of rawBody keyed by the App's webhook secret>
// Unlike the caller HMAC there is no timestamp — replay is bounded by the
// per-PR DO's delivery-GUID dedup, so the bound lives where the state lives.
// NOTHING is parsed or dispatched before the MAC verifies: the endpoint is
// public, and an accepted job mints a token and starts a billed container.
//
// The body is STREAMED with a hard byte cap — reading .text() first would
// materialize an unbounded body on a public endpoint, and string length
// undercounts bytes for non-ASCII payloads. The verified bytes are handed
// to the handler via context vars (the raw request stream is spent).
export const WEBHOOK_MAX_BODY_BYTES = 2 * 1024 * 1024;

export type WebhookVars = { webhookRawBody?: Uint8Array };
export type WebhookEnv = { Bindings: Env; Variables: WebhookVars };

const readCapped = async (
  body: ReadableStream<Uint8Array> | null,
  cap: number,
): Promise<Uint8Array<ArrayBuffer> | null> => {
  const reader = body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  // Sequential by nature — a request body is one stream; each read releases
  // the chunk's backpressure. Not an N+1.
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return concat(chunks, total);
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
};

const concat = (chunks: Uint8Array[], total: number): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
};

export const verifyWebhookSignature = createMiddleware<WebhookEnv>(async (c, next) => {
  const secret = c.env.TELSTAR_WEBHOOK_SECRET;
  if (!secret) return c.json({ error: "misconfigured" }, 503);
  const signature = c.req.header("X-Hub-Signature-256") ?? "";
  if (!signature.startsWith("sha256=")) return c.json({ error: "bad signature" }, 401);
  const declared = Number(c.req.header("content-length") ?? "0");
  if (declared > WEBHOOK_MAX_BODY_BYTES) return c.json({ error: "payload too large" }, 413);
  const raw = await readCapped(c.req.raw.body, WEBHOOK_MAX_BODY_BYTES);
  if (!raw) return c.json({ error: "payload too large" }, 413);
  const [mac, provided] = await Promise.all([
    crypto.subtle
      .importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
      .then((key) => crypto.subtle.sign("HMAC", key, raw)),
    Promise.resolve(hexDecode(signature.slice("sha256=".length))),
  ]);
  if (!provided || !bytesEqual(provided, new Uint8Array(mac)))
    return c.json({ error: "bad signature" }, 401);
  c.set("webhookRawBody", raw);
  await next();
});
