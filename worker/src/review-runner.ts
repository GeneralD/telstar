// ReviewRunner core — named-DO review lifecycle for issues #4/#7. Lives on a
// structural ctx (not cloudflare:workers) so vitest can drive it; the DO
// class in durable-object.ts is a thin binding over this.
//
// Issue #7 — the DO-vs-container inactivity design. Two clocks both bite:
//   * ctx.container.setInactivityTimeout(N) keeps the container alive for N
//     after the DO goes inactive — but container work does NOT renew the
//     DO's own eviction clock (scout finding).
//   * an evicted DO drops its in-flight stream and never sees /done.
// So BOTH layers exist: the listener's NDJSON heartbeat stream renews the
// container deadline while the DO is up, and a persistent storage alarm
// re-wakes an evicted DO which reconciles via GET /status. Hard ceiling:
// MAX_REVIEW_MS stays under the 1h installation-token lifetime.
import type { Env } from "./env";
import { getPr, GitHubApiError, postPrComment, tokenForRepo } from "./lib/github-app";
import { sha256Hex } from "./lib/bytes";
import { ndjsonLines } from "./lib/ndjson";
import { reviewRequestSchema, type ReviewRequest } from "./routes/review.schema";

const LISTENER_PORT = 8080;
const INACTIVITY_MS = 15 * 60_000; // container floor; renewed on progress
const ALARM_MS = 60_000; // DO self-wake cadence while a job runs
const STALE_MS = 10 * 60_000; // no container progress → failed
const MAX_REVIEW_MS = 50 * 60_000; // hard ceiling < 1h installation token
const IDLE_KEEP_MS = 2 * 60_000; // post-done warm window for the next job
const READY_TIMEOUT_MS = 90_000;
const READY_POLL_MS = 250;
const STATUS_TIMEOUT_MS = 15_000;
const TOKEN_MARGIN_MS = 5 * 60_000; // warm reuse requires expiry beyond the job ceiling

type RunnerContainer = Pick<
  Container,
  "running" | "start" | "monitor" | "destroy" | "getTcpPort" | "setInactivityTimeout" | "images"
>;

// Structural subset of DurableObjectState — DurableObjectState is
// assignable to it, and tests fake it directly.
export interface RunnerCtx {
  readonly storage: Pick<
    DurableObjectStorage,
    "get" | "put" | "delete" | "setAlarm" | "deleteAlarm"
  >;
  readonly container?: RunnerContainer | undefined;
  waitUntil(promise: Promise<unknown>): void;
  blockConcurrencyWhile<T>(cb: () => Promise<T>): Promise<T>;
}

type JobRecord = {
  jobId: string;
  req: ReviewRequest;
  state: "running" | "done" | "failed";
  startedAt: number;
  lastProgressAt: number;
  finishedAt: number | null;
  tokenIssuedAt: number | null;
  tokenExpiresAt: number | null; // null = PAT / non-expiring
  credsHash: string;
  exitCode: number | null;
  reviewUrl: string | null;
  reason: string | null;
};

type JobDone = { exitCode: number; reviewUrl?: string | null; reason?: string | null };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const badge = (body: string) =>
  `![agent](https://img.shields.io/badge/agent-telstar-5C5CF0)\n\n${body}`;

// Deliberate silence: renewal and cleanup calls whose failure is already
// covered — the staleness cutoff, the next alarm, or monitor() owns the
// verdict. Logging them adds noise, not signal.
const ignored = (p: Promise<unknown>): Promise<void> =>
  p.then(
    () => {},
    () => {},
  );

export class ReviewRunnerCore {
  // Bumps on every deliberate destroy so a monitor attached to an older
  // container generation can't finish a newer job's record.
  private generation = 0;

  constructor(
    private readonly ctx: RunnerCtx,
    private readonly env: Env,
  ) {
    const container = ctx.container;
    if (container?.running) {
      // DO restarted while its container lives (eviction recovery): re-attach
      // exit observation and make sure the keepalive alarm is armed.
      void ctx.blockConcurrencyWhile(async () => {
        const rec = await ctx.storage.get<JobRecord>("job");
        if (rec?.state !== "running") return;
        this.observeExit(rec.jobId);
        await ignored(container.setInactivityTimeout(INACTIVITY_MS));
        await ctx.storage.setAlarm(Date.now() + ALARM_MS);
      });
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/job") return this.acceptJob(request);
    if (request.method === "GET" && url.pathname === "/status")
      return json({
        job: (await this.ctx.storage.get<JobRecord>("job")) ?? null,
        containerRunning: this.ctx.container?.running ?? false,
      });
    return json({ error: "not found" }, 404);
  }

  // Keepalive + reconciliation: fires while a job is in flight. Survives DO
  // eviction — storage is the source of truth, /status is the container's.
  async alarm(): Promise<void> {
    const rec = await this.ctx.storage.get<JobRecord>("job");
    if (!rec || rec.state !== "running") {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const container = this.ctx.container;
    if (!container?.running) {
      await this.finish(rec, { exitCode: -1, reason: "container exited mid-review" });
      return;
    }
    const status = await this.pollStatus(container);
    if (status) {
      const fresh = status.lastProgressAt && status.lastProgressAt > rec.lastProgressAt;
      if (status.done) {
        await this.finish(rec, status.done);
        return;
      }
      if (fresh) {
        rec.lastProgressAt = status.lastProgressAt ?? rec.lastProgressAt;
        await this.ctx.storage.put("job", rec);
      }
    }
    const now = Date.now();
    if (now - rec.lastProgressAt > STALE_MS) {
      await this.abort(rec, `no container progress for ${Math.round(STALE_MS / 60_000)}m`);
      return;
    }
    if (now - rec.startedAt > MAX_REVIEW_MS) {
      await this.abort(rec, `review exceeded the ${Math.round(MAX_REVIEW_MS / 60_000)}m ceiling`);
      return;
    }
    await ignored(container.setInactivityTimeout(INACTIVITY_MS));
    await this.ctx.storage.setAlarm(now + ALARM_MS);
  }

  private async acceptJob(request: Request): Promise<Response> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const parsed = reviewRequestSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return json({ status: "rejected", issues: parsed.error.issues }, 400);
      const req = parsed.data;

      // Webhook delivery dedup: GitHub does not auto-redeliver, but manual
      // and API redeliveries preserve the X-GitHub-Delivery GUID, so the
      // same delivery can re-arrive. The GUID lives outside the body HMAC,
      // so the signed payload's fingerprint is deduped too — a captured
      // body replayed under a fresh GUID still hits the ring. Keys are
      // recorded only once the job is actually accepted — a failed first
      // attempt must not swallow the recovery redelivery. A bounded ring
      // per PR is enough.
      const DELIVERY_RING = 32;
      const keys = [
        req.delivery && `d:${req.delivery}`,
        req.fingerprint && `h:${req.fingerprint}`,
      ].filter((k): k is string => Boolean(k));
      const seen = (await this.ctx.storage.get<string[]>("deliveries")) ?? [];
      if (keys.some((k) => seen.includes(k)))
        return json({ status: "duplicate-delivery" }, 200);

      const current = await this.ctx.storage.get<JobRecord>("job");
      // Same-head skip: a successful review of this head already exists, so
      // an automatic re-trigger burns no container. Explicit commands bypass
      // it — the user asked again on purpose.
      if (
        current?.state === "done" &&
        current.req.head_sha === req.head_sha &&
        current.exitCode === 0 &&
        req.event !== "command"
      )
        return json({ status: "already-reviewed" }, 200);
      if (current?.state === "running" && current.req.head_sha === req.head_sha) {
        void this.note(
          req,
          `a review for this head SHA is already running — duplicate trigger ignored`,
        );
        return json({ status: "duplicate" }, 200);
      }

      // Freshness at serialized admission, not at the route: a delivery can
      // be delayed between the route's own gates and this point, and
      // deliveries arrive out of order — only inside blockConcurrencyWhile
      // is the check atomic with the supersede decision it protects. One
      // token mint + one GET per accepted job. A null answer means no
      // GitHub auth is configured; that falls through to mint()'s own 503.
      const live = await getPr(this.env, req.owner, req.repo, req.pr_number).catch((err) => {
        if (!(err instanceof GitHubApiError)) throw err;
        return "error" as const;
      });
      if (live === "error")
        return json({ status: "upstream-error", reason: "github pr lookup failed" }, 502);
      if (live) {
        if (live.state !== "open") return json({ status: "ignored", reason: "pr closed" }, 200);
        if (live.head_sha.toLowerCase() !== req.head_sha.toLowerCase())
          return json({ status: "ignored", reason: "stale head" }, 200);
        if (live.draft && req.event !== "command")
          return json({ status: "ignored", reason: "draft" }, 200);
      }
      if (current?.state === "running") await this.supersede(current, req);

      if (!this.env.DEVIN_CREDENTIALS_TOML)
        return json({ status: "misconfigured", reason: "DEVIN_CREDENTIALS_TOML unset" }, 503);

      const credsHash = await sha256Hex(this.env.DEVIN_CREDENTIALS_TOML);
      const container = this.ctx.container;
      if (!container) return json({ status: "misconfigured", reason: "ctx.container absent" }, 503);

      const warm =
        container.running &&
        current?.tokenIssuedAt != null &&
        (current.tokenExpiresAt === null ||
          current.tokenExpiresAt - Date.now() > MAX_REVIEW_MS + TOKEN_MARGIN_MS) &&
        current.credsHash === credsHash;

      let mintedExpiresAt: number | null = null;
      if (!warm) {
        const image = container.images.base;
        if (!image)
          return json(
            { status: "misconfigured", reason: "container image 'base' not declared" },
            503,
          );
        const token = await this.mint(req);
        if (token instanceof Response) return token;
        mintedExpiresAt = token.expiresAt;
        if (container.running) await this.retire(container, "reconfigure");
        try {
          container.start({
            image,
            instance: "basic",
            enableInternet: true,
            env: {
              DEVIN_CREDENTIALS_TOML: this.env.DEVIN_CREDENTIALS_TOML,
              GH_TOKEN: token.token,
              ...(this.env.DEVIN_MODEL ? { DEVIN_MODEL: this.env.DEVIN_MODEL } : {}),
            },
          });
        } catch (err) {
          console.error("telstar: container start failed", err);
          return json({ status: "start-failed" }, 500);
        }
        await ignored(container.setInactivityTimeout(INACTIVITY_MS));
        try {
          await this.waitReady(container);
        } catch (err) {
          await this.retire(container, "listener never became ready");
          void this.note(req, "the review container failed to start — check worker logs");
          return json({ status: "start-failed", reason: String(err) }, 503);
        }
      }

      const rec: JobRecord = {
        jobId: crypto.randomUUID(),
        req,
        state: "running",
        startedAt: Date.now(),
        lastProgressAt: Date.now(),
        finishedAt: null,
        tokenIssuedAt: warm && current ? current.tokenIssuedAt : Date.now(),
        tokenExpiresAt: warm && current ? current.tokenExpiresAt : mintedExpiresAt,
        credsHash,
        exitCode: null,
        reviewUrl: null,
        reason: null,
      };
      await this.ctx.storage.put("job", rec);
      if (keys.length)
        await this.ctx.storage.put("deliveries", [...seen, ...keys].slice(-DELIVERY_RING));
      this.observeExit(rec.jobId);
      await this.ctx.storage.setAlarm(Date.now() + ALARM_MS);
      this.ctx.waitUntil(this.consumeJob(container, rec));
      return json({ status: "started", job_id: rec.jobId, reused: warm }, 202);
    });
  }

  private async mint(req: ReviewRequest) {
    try {
      const token = await tokenForRepo(this.env, req.owner, req.repo);
      if (token) return token;
    } catch (err) {
      console.error("telstar: token mint failed", err);
      return json({ status: "upstream-error", reason: "github auth failed" }, 502);
    }
    return json(
      { status: "misconfigured", reason: "no GitHub auth (TELSTAR_APP_* or TELSTAR_GH_PAT)" },
      503,
    );
  }

  // The progress channel: POST /job returns an NDJSON stream — heartbeat
  // lines renew the container deadline while the DO is alive; the done line
  // finalizes. A dropped stream (eviction) is not a failure — alarm owns it.
  private async consumeJob(container: RunnerContainer, rec: JobRecord): Promise<void> {
    try {
      const res = await container.getTcpPort(LISTENER_PORT).fetch("http://container/job", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...rec.req, job_id: rec.jobId }),
        signal: AbortSignal.timeout(MAX_REVIEW_MS + 60_000),
      });
      if (!res.ok || !res.body) {
        await this.failRunning(rec.jobId, `listener rejected job: HTTP ${res.status}`);
        return;
      }
      let lastRenew = Date.now();
      // Sequential by design: progress events arrive in order on one stream.
      for await (const event of ndjsonLines(res.body)) {
        const e = event as {
          type?: string;
          exit_code?: number | null;
          review_url?: string | null;
          error?: string | null;
        };
        if (e.type === "heartbeat") {
          const progress = await this.touch(rec);
          if (!progress) return; // superseded or finalized elsewhere
          if (Date.now() - lastRenew > INACTIVITY_MS / 2) {
            await ignored(container.setInactivityTimeout(INACTIVITY_MS));
            lastRenew = Date.now();
          }
        }
        if (e.type === "done") {
          const current = await this.ctx.storage.get<JobRecord>("job");
          if (!current || current.jobId !== rec.jobId || current.state !== "running") return;
          await this.finish(current, {
            exitCode: e.exit_code ?? -1,
            reviewUrl: e.review_url ?? null,
            reason: e.error ?? null,
          });
          return;
        }
      }
    } catch (err) {
      // Eviction or container death mid-stream: the alarm reconciles.
      console.warn("telstar: job stream dropped", err);
    }
  }

  // Records live progress unless the job was superseded/finalized elsewhere.
  private async touch(rec: JobRecord): Promise<boolean> {
    const current = await this.ctx.storage.get<JobRecord>("job");
    if (!current || current.jobId !== rec.jobId || current.state !== "running") return false;
    current.lastProgressAt = Date.now();
    await this.ctx.storage.put("job", current);
    return true;
  }

  private async failRunning(jobId: string, reason: string): Promise<void> {
    const rec = await this.ctx.storage.get<JobRecord>("job");
    if (!rec || rec.jobId !== jobId || rec.state !== "running") return;
    await this.finish(rec, { exitCode: -1, reason });
  }

  // Terminal write: state + bookkeeping + idle timeout + PR-side visibility.
  private async finish(rec: JobRecord, done: JobDone): Promise<void> {
    rec.state = done.exitCode === 0 ? "done" : "failed";
    rec.finishedAt = Date.now();
    rec.exitCode = done.exitCode;
    rec.reviewUrl = done.reviewUrl ?? null;
    rec.reason = done.reason ?? null;
    await this.ctx.storage.put("job", rec);
    await ignored(this.ctx.storage.deleteAlarm());
    if (this.ctx.container) await ignored(this.ctx.container.setInactivityTimeout(IDLE_KEEP_MS));
    if (rec.state === "failed")
      await this.note(
        rec.req,
        `review failed (${rec.reason ?? `exit ${rec.exitCode}`}) — check worker logs`,
      );
  }

  private async abort(rec: JobRecord, reason: string): Promise<void> {
    if (this.ctx.container) await this.retire(this.ctx.container, reason);
    await this.finish(rec, { exitCode: -1, reason });
  }

  private async supersede(old: JobRecord, next: ReviewRequest): Promise<void> {
    if (this.ctx.container)
      await this.retire(this.ctx.container, `superseded by ${next.head_sha}`);
    old.state = "failed";
    old.finishedAt = Date.now();
    old.exitCode = -1;
    old.reason = `superseded by ${next.head_sha.slice(0, 12)}`;
    await this.ctx.storage.put("job", old);
    await ignored(this.ctx.storage.deleteAlarm());
    await this.note(
      next,
      `the previous review (${old.req.head_sha.slice(0, 7)}) was superseded by ${next.head_sha.slice(0, 7)}`,
    );
  }

  private async pollStatus(container: RunnerContainer): Promise<{
    done: JobDone | null;
    lastProgressAt: number | null;
  } | null> {
    try {
      const res = await container
        .getTcpPort(LISTENER_PORT)
        .fetch("http://container/status", { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
      if (!res.ok) return null;
      const st = (await res.json()) as {
        job?: {
          state?: string;
          last_progress_at?: number;
          exit_code?: number | null;
          review_url?: string | null;
          error?: string | null;
        } | null;
      };
      if (!st.job) return null;
      return {
        done:
          st.job.state === "done" || st.job.state === "failed"
            ? {
                exitCode: st.job.exit_code ?? -1,
                reviewUrl: st.job.review_url ?? null,
                reason: st.job.error ?? null,
              }
            : null,
        lastProgressAt: st.job.last_progress_at ?? null,
      };
    } catch {
      return null;
    }
  }

  private async waitReady(container: RunnerContainer): Promise<void> {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    const port = container.getTcpPort(LISTENER_PORT);
    // Sequential by design: a readiness probe only makes sense one at a time.
    while (Date.now() < deadline) {
      try {
        const res = await port.fetch("http://container/health", {
          signal: AbortSignal.timeout(1_000),
        });
        if (res.body) await ignored(res.body.cancel());
        if (res.ok) return;
      } catch {
        // port not listening yet — readiness probes may only retry
      }
      await sleep(READY_POLL_MS);
    }
    throw new Error("container listener not ready within 90s");
  }

  // Deliberate teardown: bumps the generation first so the retiring
  // container's monitor can't race a finish onto the next job's record.
  private async retire(container: RunnerContainer, reason: string): Promise<void> {
    this.generation++;
    await ignored(container.destroy(new Error(reason)));
  }

  // Each start attaches its own monitor, bound to its container generation
  // and (when known) the job it was observing — stale monitors no-op.
  private observeExit(jobId?: string): void {
    const container = this.ctx.container;
    if (!container) return;
    const gen = this.generation;
    const settle = async (done: JobDone): Promise<void> => {
      if (gen !== this.generation) return;
      const rec = await this.ctx.storage.get<JobRecord>("job");
      if (rec?.state !== "running") return;
      if (jobId !== undefined && rec.jobId !== jobId) return;
      await this.finish(rec, done);
    };
    this.ctx.waitUntil(
      container.monitor().then(
        () => settle({ exitCode: -1, reason: "container exited mid-review" }),
        (err: unknown) =>
          settle({
            exitCode: -1,
            reason: `container error: ${err instanceof Error ? err.message : String(err)}`,
          }),
      ),
    );
  }

  private async note(req: ReviewRequest, body: string): Promise<void> {
    await postPrComment(this.env, req.owner, req.repo, req.pr_number, badge(body));
  }
}
