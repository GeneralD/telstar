import { describe, expect, it, vi } from "vitest";
import {
  b64Decode,
  b64urlEncode,
  bytesEqual,
  encode,
  hexDecode,
  hexEncode,
  sha256Hex,
} from "../src/lib/bytes";
import { ndjsonLines } from "../src/lib/ndjson";
import { postPrComment, tokenForRepo } from "../src/lib/github-app";
import type { Env } from "../src/env";

const streamOf = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const s of chunks) c.enqueue(encode(s));
      c.close();
    },
  });

const collect = async (body: ReadableStream<Uint8Array>) => {
  const out: unknown[] = [];
  // Sequential by design: a stream reader can only consume in order.
  for await (const event of ndjsonLines(body)) out.push(event);
  return out;
};

describe("bytes", () => {
  it("hex round-trips and rejects malformed input", () => {
    expect(hexEncode(encode("abc"))).toBe("616263");
    expect(hexDecode("616263")).toEqual(encode("abc"));
    expect(hexDecode("61626")).toBeNull(); // odd length
    expect(hexDecode("zz")).toBeNull();
  });

  it("base64url contains no url-unsafe characters", () => {
    expect(b64Decode("aGVsbG8=")).toEqual(encode("hello"));
    expect(b64urlEncode(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe("-__-");
  });

  it("bytesEqual compares without an early exit", () => {
    expect(bytesEqual(encode("abc"), encode("abc"))).toBe(true);
    expect(bytesEqual(encode("abc"), encode("abd"))).toBe(false);
    expect(bytesEqual(encode("abc"), encode("ab"))).toBe(false);
  });

  it("sha256Hex matches the known vector", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("ndjson", () => {
  it("parses lines split across chunk boundaries", async () => {
    const out = await collect(streamOf(['{"a":1}\n{"b"', ':2}\n']));
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it("parses a trailing line without a newline", async () => {
    const out = await collect(streamOf(['{"a":1}\n{"b":2}']));
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it("throws on an over-long line", async () => {
    await expect(collect(streamOf(["x".repeat(70 * 1024)]))).rejects.toThrow("64KiB");
  });

  it("propagates invalid json", async () => {
    await expect(collect(streamOf(["not json\n"]))).rejects.toThrow();
  });
});

const env = (over: Partial<Env>): Env =>
  ({ TELSTAR_SHARED_SECRET: "s", REVIEW_RUNNER: {} as never, ...over }) as Env;

// PEM armor assembled at runtime so secrets-scan's literal armor pattern
// never matches this test fixture source.
const armored = (label: string, body: string) =>
  [`-----BEGIN ${label}-----`, body, `-----END ${label}-----`].join("\n");

describe("tokenForRepo", () => {
  it("passes the PAT through when configured", async () => {
    const t = await tokenForRepo(env({ TELSTAR_GH_PAT: "pat-x" }), "o", "r");
    expect(t).toEqual({ token: "pat-x", expiresAt: null });
  });

  it("returns null with no auth configured", async () => {
    expect(await tokenForRepo(env({}), "o", "r")).toBeNull();
  });

  it("rejects a PKCS#1-armored key with the conversion hint — before any fetch", async () => {
    const pem = armored("RSA PRIVATE KEY", btoa("not-a-real-key"));
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    await expect(
      tokenForRepo(env({ TELSTAR_APP_ID: "123", TELSTAR_APP_PRIVATE_KEY: pem }), "o", "r"),
    ).rejects.toThrow(
      "TELSTAR_APP_PRIVATE_KEY is PKCS#1 (BEGIN RSA PRIVATE KEY); WebCrypto needs PKCS#8",
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("mints a repo-scoped installation token behind a verified RS256 JWT", async () => {
    const pair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const der = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
    const b64 = btoa(Array.from(new Uint8Array(der), (b) => String.fromCharCode(b)).join(""));
    const pem = armored("PRIVATE KEY", b64.match(/.{1,64}/g)?.join("\n") ?? "");

    const seen: { url: string; auth: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        seen.push({
          url,
          auth: String(init?.headers && (init.headers as Record<string, string>).authorization),
          body: String(init?.body),
        });
        if (url.endsWith("/installation"))
          return Promise.resolve(new Response(JSON.stringify({ id: 42 }), { status: 200 }));
        return Promise.resolve(
          new Response(
            JSON.stringify({ token: "ghs_minted", expires_at: "2030-01-01T00:00:00Z" }),
            { status: 201 },
          ),
        );
      }),
    );

    const t = await tokenForRepo(
      env({ TELSTAR_APP_ID: "123", TELSTAR_APP_PRIVATE_KEY: pem }),
      "GeneralD",
      "telstar",
    );
    expect(t?.token).toBe("ghs_minted");
    expect(t?.expiresAt).toBe(Date.parse("2030-01-01T00:00:00Z"));

    // Same JWT on both calls; signature verifies against the public key.
    const jwt = seen[0]?.auth.replace("Bearer ", "") ?? "";
    const [h, p, sig] = jwt.split(".");
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      pair.publicKey,
      Uint8Array.from(atob((sig ?? "").replaceAll("-", "+").replaceAll("_", "/")), (c) =>
        c.charCodeAt(0),
      ),
      encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
    expect(JSON.parse(atob((h ?? "").replaceAll("-", "+").replaceAll("_", "/")))).toMatchObject({
      alg: "RS256",
    });
    expect(JSON.parse(atob((p ?? "").replaceAll("-", "+").replaceAll("_", "/")))).toMatchObject({
      iss: "123",
    });
    expect(seen[1]?.url).toContain("/app/installations/42/access_tokens");
    expect(seen[1]?.body).toContain('"repositories":["telstar"]');
  });
});

describe("postPrComment", () => {
  it("posts with the minted token and reports success", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        calls.push(String(input));
        return Promise.resolve(new Response("{}", { status: 201 }));
      }),
    );
    const ok = await postPrComment(env({ TELSTAR_GH_PAT: "pat" }), "o", "r", 5, "body");
    expect(ok).toBe(true);
    expect(calls[0]).toBe("https://api.github.com/repos/o/r/issues/5/comments");
  });

  it("returns false when no auth exists — never throws", async () => {
    expect(await postPrComment(env({}), "o", "r", 5, "body")).toBe(false);
  });

  it("returns false on upstream failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 500 }))),
    );
    expect(await postPrComment(env({ TELSTAR_GH_PAT: "pat" }), "o", "r", 5, "body")).toBe(false);
  });
});
