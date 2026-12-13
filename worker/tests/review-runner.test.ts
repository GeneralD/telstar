import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewRunnerCore, type RunnerCtx } from "../src/review-runner";
import { sha256Hex } from "../src/lib/bytes";
import type { Env } from "../src/env";

// Fakes mirror the live contract: storage persists across "evictions", the
// container's listener answers /health /job(NDJSON) /status, and monitor()
// stays pending until the fake decides the container exited.

type JobBody = Record<string, unknown>;

const JOB = {
  owner: "GeneralD",
  repo: "telstar",
  pr_number: 7,
  head_sha: "0123456789abcdef",
  event: "opened",
};

const postJob = (body: unknown = JOB) =>
  new Request("https://review-runner/job", { method: "POST", body: JSON.stringify(body) });

const ndjson = (lines: object[]) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const l of lines) c.enqueue(new TextEncoder().encode(`${JSON.stringify(l)}\n`));
        c.close();
      },
    }),
    { status: 200, headers: { "content-type": "application/x-ndjson" } },
  );

const openStream = () => {
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start: (c) => (ctrl = c) });
  const send = (o: object) => ctrl.enqueue(new TextEncoder().encode(`${JSON.stringify(o)}\n`));
  return { stream: new Response(stream, { status: 200 }), send, close: () => ctrl.close() };
};

const makeEnv = (over: Partial<Env> = {}): Env =>
  ({
    TELSTAR_SHARED_SECRET: "s",
    REVIEW_RUNNER: {} as DurableObjectNamespace,
    DEVIN_CREDENTIALS_TOML: "[devin]",
    TELSTAR_GH_PAT: "pat-token",
    ...over,
  }) as Env;

type FakeContainer = {
  running: boolean;
  starts: (ContainerStartupOptions | undefined)[];
  destroys: unknown[];
  timeouts: number[];
  images: Record<string, string>;
  start(options?: ContainerStartupOptions): void;
  monitor(): Promise<void>;
  destroy(error?: unknown): Promise<void>;
  getTcpPort(port: number): { fetch: (input: string, init?: RequestInit) => Response };
  setInactivityTimeout(ms: number | bigint): Promise<void>;
  exit(): void;
  jobRequests: JobBody[];
  jobStream: ReturnType<typeof openStream> | null;
  nextJob: (r: JobBody) => Response;
  status: object | null;
};

const makeContainer = (): FakeContainer => {
  let resolveMonitor: (() => void) | null = null;
  const release = () => {
    c.running = false;
    resolveMonitor?.();
  };
  const c: FakeContainer = {
    running: false,
    starts: [],
    destroys: [],
    timeouts: [],
    images: { base: "img:base" },
    jobRequests: [],
    jobStream: null,
    nextJob: () => ndjson([{ type: "done", exit_code: 0, review_url: "https://gh/r/1" }]),
    status: null,
    start: (options) => {
      c.starts.push(options);
      c.running = true;
    },
    monitor: () => new Promise<void>((res) => (resolveMonitor = res)),
    destroy: async (error) => {
      c.destroys.push(error);
      release();
    },
    getTcpPort: () => portOf(c),
    exit: release,
    setInactivityTimeout: async (ms) => void c.timeouts.push(Number(ms)),
  };
  return c;
};

const portOf = (c: FakeContainer) => ({
  fetch: (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    if (path === "/health") return new Response("{}", { status: 200 });
    if (path === "/status") return new Response(JSON.stringify({ job: c.status }), { status: 200 });
    if (path === "/job") {
      c.jobRequests.push(JSON.parse(String(init?.body)));
      const stream = openStream();
      c.jobStream = stream;
      return c.nextJob(c.jobRequests.at(-1) ?? {});
    }
    return new Response("nf", { status: 404 });
  },
});

// Single cast seam: the fakes implement the single-signature subset the
// core calls; the overloaded DurableObjectStorage/Container surfaces are
// asserted once here, not per call site.
const asRunnerCtx = (c: FakeContainer): NonNullable<RunnerCtx["container"]> =>
  c as unknown as NonNullable<RunnerCtx["container"]>;

const makeCtx = (container?: FakeContainer) => {
  const store = new Map<string, unknown>();
  const pending: Promise<unknown>[] = [];
  const alarms: number[] = [];
  let alarmDeleted = false;
  const storage = {
    get: async <T,>(k: string) => store.get(k) as T | undefined,
    put: async (k: string, v: unknown) => void store.set(k, v),
    delete: async (k: string) => store.delete(k),
    setAlarm: async (t: number) => void alarms.push(t),
    deleteAlarm: async () => void (alarmDeleted = true),
  } as unknown as RunnerCtx["storage"];
  const ctx: RunnerCtx = {
    storage,
    waitUntil: (p) => void pending.push(p),
    blockConcurrencyWhile: async (cb) => cb(),
    ...(container ? { container: asRunnerCtx(container) } : {}),
  };
  const rec = () => store.get("job") as Record<string, unknown> | undefined;
  return { ctx, store, pending, alarms, rec, alarmDeleted: () => alarmDeleted };
};

const flush = async (pending: Promise<unknown>[]) => {
  // Boot chains (acceptJob order) sit at even indices: startBoot pushes the
  // boot+consume promise first, observeExit pushes the never-resolving
  // monitor after it. Awaiting every even entry settles all job work;
  // monitors are skipped by design.
  for (let i = 0; i < pending.length; i += 2) await pending[i]?.catch(() => {});
};


// Booting is async now (record-first lifecycle): acceptJob returns before the
// container boot begins. booted() polls real timers until the boot reached
// container.start — the fake's microtask-only path settles in one tick.
const booted = async (c: FakeContainer, n = 1) =>
  vi.waitFor(() => expect(c.starts).toHaveLength(n), { timeout: 2000, interval: 5 });

// Bodies POSTed to the PR comments endpoint — the PR-side visibility path.
const commentBodies = () =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([input]) => String(input).includes("/comments"))
    .map(([, init]) => String(init?.body));

// The DO resolves the live PR at admission — mutable so a test can move the
// head, draft, or close it between "deliveries". livePrDown maps to an
// upstream GitHubApiError.
let livePr: { sha: string; draft: boolean; state: string };
let livePrDown = false;

beforeEach(() => {
  livePr = { sha: JOB.head_sha, draft: false, state: "open" };
  livePrDown = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/pulls/")) {
        if (livePrDown) return new Response("github down", { status: 500 });
        return new Response(
          JSON.stringify({
            head: { sha: livePr.sha },
            user: { login: "GeneralD", type: "User" },
            draft: livePr.draft,
            state: livePr.state,
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 201 });
    }),
  );
});

describe("ReviewRunnerCore /job", () => {
  it("starts the container with secrets env and finishes on the done line", async () => {
    const c = makeContainer();
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    const res = await runner.fetch(postJob());
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ status: "started" });
    await booted(c);
    expect(c.starts[0]?.env).toMatchObject({
      DEVIN_CREDENTIALS_TOML: "[devin]",
      GH_TOKEN: "pat-token",
      DEVIN_MODEL: "swe-2-1", // the free floor is always passed explicitly
    });
    expect(c.jobRequests[0]).toMatchObject({ owner: "GeneralD", pr_number: 7 });
    await flush(pending);
    expect(rec()).toMatchObject({ state: "done", exitCode: 0, reviewUrl: "https://gh/r/1" });
  });

  it("rejects a schema-invalid body", async () => {
    const { ctx } = makeCtx(makeContainer());
    const res = await new ReviewRunnerCore(ctx, makeEnv()).fetch(
      postJob({ owner: "x" }),
    );
    expect(res.status).toBe(400);
  });

  it("503s when devin credentials are not configured", async () => {
    const { ctx } = makeCtx(makeContainer());
    const env = makeEnv();
    delete (env as { DEVIN_CREDENTIALS_TOML?: string }).DEVIN_CREDENTIALS_TOML;
    const res = await new ReviewRunnerCore(ctx, env).fetch(postJob());
    expect(res.status).toBe(503);
  });

  it("503s when no github auth is configured", async () => {
    const { ctx } = makeCtx(makeContainer());
    const res = await new ReviewRunnerCore(
      ctx,
      makeEnv({ TELSTAR_GH_PAT: undefined }),
    ).fetch(postJob());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "misconfigured" });
  });

  it("marks a same-SHA retry as duplicate while a job runs — silently for automatic events", async () => {
    const c = makeContainer();
    c.nextJob = () => {
      const s = openStream(); // never completes
      c.jobStream = s;
      return s.stream;
    };
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await booted(c);
    // The App webhook AND the Actions caller both route the same pull_request
    // event, so one duplicate lands on every PR — commenting it would be noise.
    const dup = await runner.fetch(postJob());
    expect(await dup.json()).toMatchObject({ status: "duplicate" });
    expect(c.starts).toHaveLength(1);
    c.jobStream?.close();
    await flush(pending);
    expect(rec()?.state).toBe("running");
    expect(commentBodies().some((b) => b.includes("already running"))).toBe(false);
  });

  it("notes a same-SHA duplicate for an explicit command — the user sees nothing otherwise", async () => {
    const c = makeContainer();
    c.nextJob = () => {
      const s = openStream(); // never completes
      c.jobStream = s;
      return s.stream;
    };
    const { ctx, pending } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await booted(c);
    const dup = await runner.fetch(postJob({ ...JOB, event: "command", command: "review" }));
    expect(await dup.json()).toMatchObject({ status: "duplicate" });
    c.jobStream?.close();
    await flush(pending);
    expect(commentBodies().some((b) => b.includes("already running"))).toBe(true);
  });

  it("supersedes a running job on a new head SHA", async () => {
    const c = makeContainer();
    const streams: ReturnType<typeof openStream>[] = [];
    c.nextJob = () => {
      const s = openStream();
      streams.push(s);
      return s.stream;
    };
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await booted(c);
    livePr.sha = "ffffffffffffffff"; // the PR's head moved between deliveries
    const res = await runner.fetch(postJob({ ...JOB, head_sha: "ffffffffffffffff" }));
    expect(res.status).toBe(202);
    expect(c.destroys.length).toBeGreaterThanOrEqual(1);
    await booted(c, 2);
    streams.forEach((s) => s.close());
    await flush(pending);
    expect(rec()).toMatchObject({ state: "running" });
    expect((rec()?.req as { head_sha: string }).head_sha).toBe("ffffffffffffffff");
    // The retired container's monitor must not post "exited mid-review" —
    // the supersede note is the only PR-side signal for the old job.
    expect(commentBodies().some((b) => b.includes("exited mid-review"))).toBe(false);
    expect(commentBodies().some((b) => b.includes("superseded"))).toBe(true);
  });

  it("drops a repeated webhook delivery GUID before any work", async () => {
    const c = makeContainer();
    const { ctx, pending } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob({ ...JOB, delivery: "guid-1" }));
    const dup = await runner.fetch(postJob({ ...JOB, delivery: "guid-1" }));
    expect(await dup.json()).toMatchObject({ status: "duplicate-delivery" });
    await pending.at(-1);
    expect(c.jobRequests).toHaveLength(1);
  });

  it("lets a redelivery through after a failed first attempt", async () => {
    const c = makeContainer();
    const { ctx, pending } = makeCtx(c);
    const bad = new ReviewRunnerCore(ctx, makeEnv({ DEVIN_CREDENTIALS_TOML: undefined }));
    const first = await bad.fetch(postJob({ ...JOB, delivery: "guid-9" }));
    expect(first.status).toBe(503);
    const good = new ReviewRunnerCore(ctx, makeEnv());
    const res = await good.fetch(postJob({ ...JOB, delivery: "guid-9" }));
    expect(res.status).toBe(202);
    await pending.at(-1);
    expect(c.jobRequests).toHaveLength(1);
  });

  it("skips an automatic re-trigger once a head was reviewed", async () => {
    const c = makeContainer();
    const { ctx, pending } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await pending.at(-1);
    const res = await runner.fetch(postJob({ ...JOB, delivery: "guid-2" }));
    expect(await res.json()).toMatchObject({ status: "already-reviewed" });
    expect(c.jobRequests).toHaveLength(1);
  });

  it("lets an explicit command re-review a finished head", async () => {
    const c = makeContainer();
    const { ctx, pending } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await pending.at(-1);
    const res = await runner.fetch(
      postJob({ ...JOB, event: "command", command: "full-review", delivery: "guid-3" }),
    );
    expect(res.status).toBe(202);
    await pending.at(-1);
    expect(c.jobRequests).toHaveLength(2);
  });

  it("drops a captured body replayed under a fresh delivery GUID", async () => {
    const c = makeContainer();
    const { ctx, pending } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob({ ...JOB, delivery: "g-1", fingerprint: "fp-1" }));
    const replay = await runner.fetch(postJob({ ...JOB, delivery: "g-2", fingerprint: "fp-1" }));
    expect(await replay.json()).toMatchObject({ status: "duplicate-delivery" });
    await pending.at(-1);
    expect(c.jobRequests).toHaveLength(1);
  });

  it("refuses a delayed delivery whose head the PR has moved past", async () => {
    // The R4 race: H1's request is delayed until after H2's job is running.
    // Without an admission-side check it would supersede H2 and leave the
    // current head unreviewed.
    const c = makeContainer();
    c.nextJob = () => {
      const s = openStream();
      c.jobStream = s;
      return s.stream;
    };
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    livePr.sha = "ffffffffffffffff"; // head moved to H2 before H1 arrives
    await runner.fetch(postJob({ ...JOB, head_sha: "ffffffffffffffff", delivery: "g-h2" }));
    await booted(c);
    livePr.sha = "ffffffffffffffff";
    const late = await runner.fetch(
      postJob({ ...JOB, head_sha: JOB.head_sha, delivery: "g-h1" }),
    );
    expect(await late.json()).toMatchObject({ status: "ignored", reason: "stale head" });
    expect(rec()?.state).toBe("running"); // H2 keeps running
    expect((rec()?.req as { head_sha: string }).head_sha).toBe("ffffffffffffffff");
    c.jobStream?.close();
    await flush(pending);
  });

  it("ignores jobs for PRs that turned draft or closed before admission", async () => {
    const c = makeContainer();
    const { ctx } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    livePr.draft = true;
    expect(await (await runner.fetch(postJob())).json()).toMatchObject({
      status: "ignored",
      reason: "draft",
    });
    // An explicit command is explicit — drafts are allowed there.
    const cmd = await runner.fetch(
      postJob({ ...JOB, event: "command", command: "review", delivery: "g-c1" }),
    );
    expect(cmd.status).toBe(202);
    livePr.state = "closed";
    // A different head so the same-sha early-outs don't fire first.
    const closed = await runner.fetch(postJob({ ...JOB, head_sha: "dddddddddddddddd" }));
    expect(await closed.json()).toMatchObject({ status: "ignored", reason: "pr closed" });
  });

  it("answers 502 when the live PR lookup fails upstream", async () => {
    const c = makeContainer();
    const { ctx } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    livePrDown = true;
    const res = await runner.fetch(postJob());
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ status: "upstream-error" });
    expect(c.jobRequests).toHaveLength(0);
  });
});

describe("ReviewRunnerCore warm reuse", () => {
  const seedFinished = async (
    over: Record<string, unknown>,
  ): Promise<ReturnType<typeof makeCtx> & { container: FakeContainer }> => {
    const c = makeContainer();
    c.running = true; // still warm from the previous job
    const box = makeCtx(c);
    await box.ctx.storage.put("job", {
      jobId: "j0",
      req: JOB,
      state: "done",
      startedAt: Date.now() - 70 * 60_000,
      lastProgressAt: Date.now() - 70 * 60_000,
      finishedAt: Date.now() - 10 * 60_000,
      tokenIssuedAt: Date.now() - 10 * 60_000,
      credsHash: await sha256Hex("[devin]"),
      exitCode: 0,
      reviewUrl: "https://gh/r/0",
      reason: null,
      ...over,
    });
    return Object.assign(box, { container: c });
  };

  it("reuses the container when the token outlives the ceiling plus margin", async () => {
    const expiresAt = Date.now() + 60 * 60_000;
    const box = await seedFinished({ tokenExpiresAt: expiresAt });
    livePr.sha = "aaaaaaaaaaaaaaaa";
    const res = await new ReviewRunnerCore(box.ctx, makeEnv()).fetch(
      postJob({ ...JOB, head_sha: "aaaaaaaaaaaaaaaa" }),
    );
    expect(res.status).toBe(202);
    await flush(box.pending);
    expect(box.container.starts).toHaveLength(0); // no cold start, no new mint
    expect(box.rec()).toMatchObject({ tokenExpiresAt: expiresAt });
  });

  it("cold-starts when the token dies inside the job ceiling", async () => {
    const box = await seedFinished({ tokenExpiresAt: Date.now() + 30 * 60_000 });
    livePr.sha = "bbbbbbbbbbbbbbbb";
    const res = await new ReviewRunnerCore(box.ctx, makeEnv()).fetch(
      postJob({ ...JOB, head_sha: "bbbbbbbbbbbbbbbb" }),
    );
    expect(res.status).toBe(202);
    await flush(box.pending);
    expect(box.container.starts).toHaveLength(1);
    expect(box.rec()).toMatchObject({ tokenExpiresAt: null }); // PAT mint
  });
});

describe("ReviewRunnerCore alarm", () => {
  const runningRec = (over: Record<string, unknown> = {}) => ({
    jobId: "j1",
    req: JOB,
    state: "running",
    startedAt: Date.now() - 60_000,
    lastProgressAt: Date.now() - 60_000,
    finishedAt: null,
    tokenIssuedAt: Date.now() - 60_000,
    tokenExpiresAt: null,
    credsHash: "x",
    exitCode: null,
    reviewUrl: null,
    reason: null,
    ...over,
  });

  const seed = async (
    rec: Record<string, unknown> | null,
  ): Promise<ReturnType<typeof makeCtx> & { container: FakeContainer }> => {
    const c = makeContainer();
    const box = makeCtx(c);
    if (rec) await box.ctx.storage.put("job", rec);
    return Object.assign(box, { container: c });
  };

  it("clears the alarm when no job is running", async () => {
    const box = await seed(null);
    await new ReviewRunnerCore(box.ctx, makeEnv()).alarm();
    expect(box.alarmDeleted()).toBe(true);
  });

  it("fails the job when its container is gone", async () => {
    const box = await seed(runningRec());
    box.container.running = false;
    await new ReviewRunnerCore(box.ctx, makeEnv()).alarm();
    expect(box.rec()).toMatchObject({ state: "failed", exitCode: -1 });
  });

  it("aborts on staleness beyond the cutoff and reports PR-side", async () => {
    const box = await seed(runningRec({ lastProgressAt: Date.now() - 21 * 60_000 }));
    box.container.running = true;
    box.container.status = { state: "running", last_progress_at: Date.now() - 21 * 60_000 };
    await new ReviewRunnerCore(box.ctx, makeEnv()).alarm();
    expect(box.container.destroys).toHaveLength(1);
    expect(box.rec()).toMatchObject({ state: "failed" });
    // abort owns the verdict — exactly one failure comment, none from the
    // retired container's monitor.
    expect(commentBodies().filter((b) => b.includes("review failed"))).toHaveLength(1);
  });

  it("finishes from /status when the stream was dropped (reconciliation)", async () => {
    const box = await seed(runningRec());
    box.container.running = true;
    box.container.status = {
      state: "done",
      exit_code: 0,
      review_url: "https://gh/r/2",
      last_progress_at: Date.now(),
    };
    await new ReviewRunnerCore(box.ctx, makeEnv()).alarm();
    expect(box.rec()).toMatchObject({ state: "done", reviewUrl: "https://gh/r/2" });
  });

  it("renews the container deadline and rearms while fresh", async () => {
    const box = await seed(runningRec({ lastProgressAt: Date.now() - 1000 }));
    box.container.running = true;
    box.container.status = { state: "running", last_progress_at: Date.now() };
    await new ReviewRunnerCore(box.ctx, makeEnv()).alarm();
    expect(box.container.timeouts.length).toBeGreaterThanOrEqual(1);
    // 2 arms: the constructor's eviction-recovery re-arm + this alarm()'s.
    expect(box.alarms.length).toBe(2);
    expect(box.rec()?.state).toBe("running");
  });
});

describe("ReviewRunnerCore container exit", () => {
  it("monitor() resolves a mid-review exit into a failed job", async () => {
    const c = makeContainer();
    c.nextJob = () => {
      const s = openStream();
      c.jobStream = s;
      return s.stream;
    };
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await booted(c);
    c.exit();
    await vi.waitFor(() => expect(rec()).toMatchObject({ state: "failed", exitCode: -1 }), {
      timeout: 2000,
      interval: 5,
    });
    c.jobStream?.close();
    await flush(pending);
  });

  it("observes the NEW container after a supersede — its exit fails the new job", async () => {
    const c = makeContainer();
    const streams: ReturnType<typeof openStream>[] = [];
    c.nextJob = () => {
      const s = openStream();
      c.jobStream = s;
      streams.push(s);
      return s.stream;
    };
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    await runner.fetch(postJob());
    await booted(c);
    livePr.sha = "ffffffffffffffff";
    await runner.fetch(postJob({ ...JOB, head_sha: "ffffffffffffffff" }));
    await booted(c, 2);
    c.exit(); // the post-supersede container dies mid-review
    await vi.waitFor(
      () =>
        expect(rec()).toMatchObject({
          state: "failed",
          exitCode: -1,
          reason: expect.stringContaining("exited mid-review"),
        }),
      { timeout: 2000, interval: 5 },
    );
    streams.forEach((s) => s.close());
    await flush(pending);
  });
});

describe("ReviewRunnerCore stuck-boot self-healing", () => {
  it("fails loudly with a PR comment when container start throws", async () => {
    const c = makeContainer();
    c.start = () => {
      throw new Error("image pull exploded");
    };
    const { ctx, pending, rec } = makeCtx(c);
    const runner = new ReviewRunnerCore(ctx, makeEnv());
    const res = await runner.fetch(postJob());
    expect(res.status).toBe(202); // admission is fast — the boot owns the failure
    await flush(pending);
    expect(rec()).toMatchObject({ state: "failed", exitCode: -1 });
    expect(rec()?.reason).toEqual(expect.stringContaining("start failed"));
    expect(commentBodies().some((b) => b.includes("review failed"))).toBe(true);
  });

  it("fails loudly when the listener never becomes ready", async () => {
    const c = makeContainer();
    c.getTcpPort = () => ({
      fetch: () => {
        throw new Error("connection refused");
      },
    });
    const { ctx, pending, rec } = makeCtx(c);
    // Real timers with an injected small readiness budget. The fake-timer
    // pumping this replaces deadlocked intermittently on CI (timed out at the
    // 5s default on the deploy gate, never locally) — the interleaved
    // real-async boot chain does not reliably settle inside fake time.
    const runner = new ReviewRunnerCore(ctx, makeEnv(), { timeoutMs: 300, pollMs: 20 });
    const res = await runner.fetch(postJob());
    expect(res.status).toBe(202); // admission is fast — the boot owns the failure
    const boot = pending[0];
    if (!boot) throw new Error("no boot in flight");
    await boot.catch(() => {});
    expect(rec()).toMatchObject({ state: "failed" });
    expect(rec()?.reason).toEqual(expect.stringContaining("failed to start"));
  });

  it("restarts a boot whose isolate died mid-boot (alarm recovery)", async () => {
    const c = makeContainer();
    const box = makeCtx(c);
    // Seed a booting record as it exists after acceptJob, on a FRESH core —
    // bootInFlight is null by construction, which is the eviction signature.
    await box.ctx.storage.put("job", {
      jobId: "j-boot",
      req: JOB,
      state: "booting",
      startedAt: Date.now(),
      lastProgressAt: Date.now(),
      finishedAt: null,
      tokenIssuedAt: null,
      tokenExpiresAt: null,
      credsHash: "",
      exitCode: null,
      reviewUrl: null,
      reason: null,
    });
    c.running = true; // constructor recovery path arms the alarm
    const runner = new ReviewRunnerCore(box.ctx, makeEnv());
    await runner.alarm();
    await booted(c);
    expect(c.jobRequests).toHaveLength(1); // the restarted boot consumed the job
    await flush(box.pending);
    expect(box.rec()).toMatchObject({ state: "done", exitCode: 0 });
  });

  it("times out a boot that never converges instead of hanging silent", async () => {
    const c = makeContainer();
    const box = makeCtx(c);
    await box.ctx.storage.put("job", {
      jobId: "j-zombie",
      req: JOB,
      state: "booting",
      startedAt: Date.now() - 21 * 60_000,
      lastProgressAt: Date.now() - 21 * 60_000,
      finishedAt: null,
      tokenIssuedAt: null,
      tokenExpiresAt: null,
      credsHash: "",
      exitCode: null,
      reviewUrl: null,
      reason: null,
    });
    await new ReviewRunnerCore(box.ctx, makeEnv()).alarm();
    expect(box.rec()).toMatchObject({ state: "failed", exitCode: -1 });
    expect(box.rec()?.reason).toEqual(expect.stringContaining("no container progress"));
    expect(commentBodies().some((b) => b.includes("review failed"))).toBe(true);
  });
});

describe("ReviewRunnerCore /status", () => {
  it("reports stored job state and container liveness", async () => {
    const c = makeContainer();
    const box = makeCtx(c);
    const runner = new ReviewRunnerCore(box.ctx, makeEnv());
    const res = await runner.fetch(new Request("https://review-runner/status"));
    expect(await res.json()).toMatchObject({ job: null, containerRunning: false });
  });
});
