import { describe, expect, it } from "vitest";
import app from "../src/app";

const TEST_SECRET = "test-secret";

const sign = async (body: string, timestamp: number) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(TEST_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${body}`),
  );
  return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

const fakeRunner = {
  idFromName: (name: string) => name,
  get: () => ({ fetch: async () => new Response("stub", { status: 501 }) }),
} as unknown as DurableObjectNamespace;

const env = { TELSTAR_SHARED_SECRET: TEST_SECRET, REVIEW_RUNNER: fakeRunner };

const post = async (body: string, timestamp = Math.floor(Date.now() / 1000)) =>
  app.fetch(
    new Request("https://telstar.test/review", {
      method: "POST",
      headers: {
        "X-Telstar-Timestamp": String(timestamp),
        "X-Telstar-Signature": await sign(body, timestamp),
      },
      body,
    }),
    env,
  );

const VALID = JSON.stringify({
  owner: "GeneralD",
  repo: "telstar",
  pr_number: 1,
  head_sha: "0123456789abcdef",
  event: "opened",
});

describe("/health", () => {
  it("returns ok", async () => {
    const res = await app.fetch(new Request("https://telstar.test/health"), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("POST /review signature gate", () => {
  it("rejects a request with no signature headers", async () => {
    const res = await app.fetch(
      new Request("https://telstar.test/review", { method: "POST", body: VALID }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("rejects a wrong HMAC", async () => {
    const res = await app.fetch(
      new Request("https://telstar.test/review", {
        method: "POST",
        headers: {
          "X-Telstar-Timestamp": String(Math.floor(Date.now() / 1000)),
          "X-Telstar-Signature": "sha256=deadbeef",
        },
        body: VALID,
      }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("rejects a stale timestamp", async () => {
    const stale = Math.floor(Date.now() / 1000) - 400;
    const res = await post(VALID, stale);
    expect(res.status).toBe(401);
  });

  it("accepts a correctly signed request", async () => {
    const res = await post(VALID);
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ accepted: true });
  });
});

describe("POST /review schema gate", () => {
  it("rejects a body missing head_sha", async () => {
    const res = await post(JSON.stringify({ owner: "o", repo: "r", pr_number: 1, event: "opened" }));
    expect(res.status).toBe(400);
  });

  it("rejects a non-PR event", async () => {
    const res = await post(
      JSON.stringify({ ...JSON.parse(VALID), event: "pushed" }),
    );
    expect(res.status).toBe(400);
  });
});
