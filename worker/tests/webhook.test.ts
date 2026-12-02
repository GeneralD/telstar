import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/app";

const SECRET = "webhook-secret";

const sign = async (body: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

// The DO stub records every dispatch — which runner name and which job body.
let jobs: { name: string; body: Record<string, unknown> }[];
const fakeRunner = {
  getByName: (name: string) => ({
    fetch: async (input: string, init?: RequestInit) => {
      jobs.push({ name, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ status: "started" }), {
        status: 202,
        headers: { "content-type": "application/json" },
      });
    },
  }),
} as unknown as DurableObjectNamespace;

const env = {
  TELSTAR_SHARED_SECRET: "s",
  TELSTAR_WEBHOOK_SECRET: SECRET,
  TELSTAR_GH_PAT: "pat-token",
  REVIEW_RUNNER: fakeRunner,
  TELSTAR_OWNER_POLICY: JSON.stringify({
    owners: {
      GeneralD: { authors: ["*"] },
      jozobeer: { authors: ["GeneralD"] },
    },
    unlisted: "deny",
  }),
};

const post = async (
  event: string,
  payload: unknown,
  delivery = "guid-1",
  envOver: Record<string, unknown> = {},
) => {
  const body = JSON.stringify(payload);
  return app.fetch(
    new Request("https://telstar.test/webhook", {
      method: "POST",
      headers: {
        "X-Hub-Signature-256": await sign(body),
        "X-GitHub-Event": event,
        "X-GitHub-Delivery": delivery,
      },
      body,
    }),
    { ...env, ...envOver },
  );
};

const prPayload = (over: Record<string, unknown> = {}) => ({
  action: "opened",
  pull_request: {
    number: 7,
    draft: false,
    author_association: "OWNER",
    user: { login: "GeneralD", type: "User" },
    head: { sha: "0123456789abcdef" },
    ...over,
  },
  repository: { name: "telstar", owner: { login: "GeneralD" } },
});

const commentPayload = (over: Record<string, unknown> = {}) => ({
  action: "created",
  issue: { number: 7, pull_request: { url: "https://api.github.com/x" } },
  comment: {
    body: "/telstar review",
    author_association: "OWNER",
    user: { login: "GeneralD", type: "User" },
  },
  repository: { name: "telstar", owner: { login: "GeneralD" } },
  ...over,
});

// getPr's installation-token mint + pulls lookup, PAT path: every fetch is
// GitHub API — answer the PR lookup, fail anything unexpected loudly.
beforeEach(() => {
  jobs = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/pulls/7"))
        return new Response(
          JSON.stringify({
            head: { sha: "0123456789abcdef" },
            user: { login: "GeneralD", type: "User" },
            draft: false,
            state: "open",
          }),
        );
      return new Response("unexpected", { status: 500 });
    }),
  );
});

describe("POST /webhook signature gate", () => {
  it("rejects unsigned traffic before parsing", async () => {
    const res = await app.fetch(
      new Request("https://telstar.test/webhook", {
        method: "POST",
        headers: { "X-GitHub-Event": "pull_request" },
        body: "not even json",
      }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("rejects a wrong MAC", async () => {
    const res = await app.fetch(
      new Request("https://telstar.test/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": "sha256=deadbeef", "X-GitHub-Event": "ping" },
        body: "{}",
      }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("rejects an oversize body before reading it all", async () => {
    const res = await app.fetch(
      new Request("https://telstar.test/webhook", {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": "sha256=deadbeef",
          "X-GitHub-Event": "ping",
          "content-length": String(3 * 1024 * 1024),
        },
        body: "{}",
      }),
      env,
    );
    expect(res.status).toBe(413);
  });

  it("stops reading a chunked body past the byte cap", async () => {
    // Pull-based stream: the reader asks for each 64 KiB chunk. If the cap
    // aborts mid-read, pulls stop near 2 MiB — a whole-body read would pull
    // every chunk (unbounded here, so cap the generator at 64 chunks).
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(ctl) {
        pulls += 1;
        if (pulls > 64) return ctl.close();
        ctl.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const res = await app.fetch(
      new Request("https://telstar.test/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": "sha256=deadbeef", "X-GitHub-Event": "ping" },
        body: stream,
        // @ts-expect-error undici stream bodies need this flag
        duplex: "half",
      }),
      env,
    );
    expect(res.status).toBe(413);
    expect(pulls).toBeLessThanOrEqual(40); // ~2.5 MiB of pulls, not all 4 MiB
  });

  it("fails closed when the secret is undeployed", async () => {
    const body = "{}";
    const res = await app.fetch(
      new Request("https://telstar.test/webhook", {
        method: "POST",
        headers: { "X-Hub-Signature-256": await sign(body), "X-GitHub-Event": "ping" },
        body,
      }),
      { ...env, TELSTAR_WEBHOOK_SECRET: undefined },
    );
    expect(res.status).toBe(503);
  });

  it("answers malformed signed JSON with the ignored contract", async () => {
    const body = "{not json";
    const res = await app.fetch(
      new Request("https://telstar.test/webhook", {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": await sign(body),
          "X-GitHub-Event": "pull_request",
          "X-GitHub-Delivery": "g-bad",
        },
        body,
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ignored" });
    expect(jobs).toHaveLength(0);
  });

  it("ignores events outside the subscribed set", async () => {
    const res = await post("ping", { zen: "keep it logically awesome" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ignored" });
    expect(jobs).toHaveLength(0);
  });
});

describe("POST /webhook pull_request", () => {
  it("dispatches opened PRs into the per-PR runner", async () => {
    const res = await post("pull_request", prPayload());
    expect(res.status).toBe(202);
    expect(jobs[0]).toMatchObject({
      name: "v2/GeneralD/telstar#7",
      body: {
        owner: "GeneralD",
        repo: "telstar",
        pr_number: 7,
        head_sha: "0123456789abcdef",
        event: "opened",
        delivery: "guid-1",
      },
    });
  });

  it("skips drafts", async () => {
    const res = await post("pull_request", prPayload({ draft: true }));
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "draft" });
    expect(jobs).toHaveLength(0);
  });

  it("skips bot-authored PRs", async () => {
    const res = await post(
      "pull_request",
      prPayload({ user: { login: "dependabot[bot]", type: "Bot" } }),
    );
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "bot" });
    expect(jobs).toHaveLength(0);
  });

  it("skips actions outside the caller parity set", async () => {
    const res = await post("pull_request", prPayload(), "g-4");
    // `assigned` etc. never reach the schema enum → ignored, not an error.
    const res2 = await post("pull_request", { ...prPayload(), action: "closed" }, "g-5");
    for (const r of [res, res2]) expect(r.status).toBeLessThan(300);
    expect(jobs).toHaveLength(1); // only the `opened` one dispatched
  });

  it("ignores PRs from authors who cannot spend (fork passerby)", async () => {
    const res = await post(
      "pull_request",
      prPayload({ author_association: "NONE", user: { login: "stranger", type: "User" } }),
    );
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "author cannot spend" });
    expect(jobs).toHaveLength(0);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("applies the per-owner author policy", async () => {
    const payload = {
      ...prPayload({ user: { login: "someone-else", type: "User" } }),
      repository: { name: "thing", owner: { login: "jozobeer" } },
    };
    const res = await post("pull_request", payload);
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "author policy" });
    expect(jobs).toHaveLength(0);
  });

  it("lets the policy's named author through", async () => {
    const payload = {
      ...prPayload(),
      repository: { name: "thing", owner: { login: "jozobeer" } },
    };
    const res = await post("pull_request", payload);
    expect(res.status).toBe(202);
    expect(jobs[0]?.name).toBe("v2/jozobeer/thing#7");
  });

  it("drops unlisted owners when unlisted=deny", async () => {
    // The public-app gate: any account can install a public app, and signed
    // events from foreign repos must never reach a billed container.
    const payload = {
      ...prPayload(),
      repository: { name: "thing", owner: { login: "stranger" } },
    };
    const res = await post("pull_request", payload);
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "author policy" });
    expect(jobs).toHaveLength(0);
  });

  it("allows all owners when no policy is configured", async () => {
    // The OSS-clone default: a private app's installs are themselves
    // authorization, so an absent policy reviews any owner.
    const payload = {
      ...prPayload(),
      repository: { name: "thing", owner: { login: "stranger" } },
    };
    const res = await post("pull_request", payload, "guid-nopolicy", {
      TELSTAR_OWNER_POLICY: undefined,
    });
    expect(res.status).toBe(202);
    expect(jobs[0]?.name).toBe("v2/stranger/thing#7");
  });

  it("fails closed on a malformed policy", async () => {
    // The warn must stay a single static string — a zod path interpolated
    // in, or an err argument appended, serializes owner names from the
    // deployment policy into Worker logs. Pin the exact call shape.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post("pull_request", prPayload(), "guid-badjson", {
      TELSTAR_OWNER_POLICY: "{not json",
    });
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "author policy" });
    expect(jobs).toHaveLength(0);
    // Every recorded call, not just the first — a second warn carrying an
    // err argument would slip past toHaveBeenCalledWith's any-call match.
    expect(warn.mock.calls).toEqual([
      ["telstar: TELSTAR_OWNER_POLICY malformed — denying all dispatches"],
    ]);
    warn.mockRestore();
  });

  it("fails closed on a typo'd policy key", async () => {
    // zod strips unknown keys; without .strict() "unllisted" would parse
    // fine and silently restore unlisted=allow — the public-app hole.
    const typo = JSON.stringify({
      owners: { GeneralD: { authors: ["*"] } },
      unllisted: "deny",
    });
    const res = await post("pull_request", prPayload(), "guid-typo", {
      TELSTAR_OWNER_POLICY: typo,
    });
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "author policy" });
    expect(jobs).toHaveLength(0);
  });

  it("carries the signed-body fingerprint into the runner job", async () => {
    // The delivery GUID is outside the body HMAC — the runner dedups on the
    // payload's own hash so a captured body replayed under a fresh GUID
    // still drops before it can bill a container.
    const res = await post("pull_request", prPayload());
    expect(res.status).toBe(202);
    expect(jobs[0]?.body).toMatchObject({
      delivery: "guid-1",
      fingerprint: expect.any(String),
    });
    expect(String(jobs[0]?.body.fingerprint)).toHaveLength(64);
  });
});

describe("POST /webhook issue_comment", () => {
  it("ignores plain issue comments", async () => {
    const payload = commentPayload();
    delete (payload.issue as Record<string, unknown>).pull_request;
    const res = await post("issue_comment", payload);
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "not a PR comment" });
  });

  it("ignores comments without a command word", async () => {
    const payload = commentPayload();
    (payload.comment as Record<string, unknown>).body = "looks good to me";
    const res = await post("issue_comment", payload);
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "no command" });
  });

  it("ignores bot comments", async () => {
    const payload = commentPayload();
    (payload.comment as Record<string, unknown>).user = {
      login: "coderabbitai[bot]",
      type: "Bot",
    };
    const res = await post("issue_comment", payload);
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "bot" });
  });

  it("ignores commands from accounts that cannot spend", async () => {
    const payload = commentPayload();
    (payload.comment as Record<string, unknown>).author_association = "NONE";
    const res = await post("issue_comment", payload);
    expect(await res.json()).toMatchObject({
      status: "ignored",
      reason: "commenter cannot spend",
    });
    expect(jobs).toHaveLength(0);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("lets a collaborator's command through", async () => {
    const payload = commentPayload();
    (payload.comment as Record<string, unknown>).author_association = "COLLABORATOR";
    (payload.comment as Record<string, unknown>).user = {
      login: "someone-else",
      type: "User",
    };
    const res = await post("issue_comment", payload);
    expect(res.status).toBe(202);
    expect(jobs[0]?.body).toMatchObject({ command: "review" });
  });

  it("resolves the head SHA and dispatches a command event", async () => {
    const res = await post("issue_comment", commentPayload());
    expect(res.status).toBe(202);
    expect(jobs[0]?.body).toMatchObject({
      head_sha: "0123456789abcdef",
      event: "command",
      command: "review",
    });
  });

  it("maps 'full review' to the full-review command", async () => {
    const payload = commentPayload();
    (payload.comment as Record<string, unknown>).body = "@telstar-review full review";
    const res = await post("issue_comment", payload);
    expect(res.status).toBe(202);
    expect(jobs[0]?.body).toMatchObject({ command: "full-review" });
  });

  it("skips commands on closed PRs", async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/pulls/7"))
        return new Response(
          JSON.stringify({
            head: { sha: "feed" },
            user: { login: "GeneralD", type: "User" },
            draft: false,
            state: "closed",
          }),
        );
      return new Response("unexpected", { status: 500 });
    });
    const res = await post("issue_comment", commentPayload());
    expect(await res.json()).toMatchObject({ status: "ignored", reason: "pr closed" });
    expect(jobs).toHaveLength(0);
  });
});
