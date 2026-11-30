# PRODUCT

## Repo

- `GeneralD/telstar` — bound in Phase 1, never re-derived. Every repo-scoped `gh` carries `-R GeneralD/telstar`.
- root: `/Users/yumenosuke-k/.local/share/ghq/github.com/GeneralD/telstar` — every squad/worker brief carries it; every `exec` uses it (or a subpath) as `workdir`. Subagents start in `~/.config` — **never** a telstar path.
- Public repo. **No secret value, personal identifier, or dotfiles-private content may ever be committed** — `plugin/` ports public-safe content only (see House style).

## Stack

- Edge: TypeScript Worker, **Hono** (app factory + middleware chain), native **Durable Object `ctx.container`** API — NOT `@cloudflare/containers` (deprecated).
- Container image: `node:24-bookworm-slim` (glibc — alpine/musl rejected for the prebuilt devin binary), `npm i -g devin@<pinned ARG>`, `git` + `gh` + `ca-certificates`, zero-dep `node:http` listener.
- Plugin: `plugin/rootfs/` mirrors container `$HOME`; `MANIFEST` + `sync.sh` + `tests/manifest.bats`.
- Workflows: `workflow_call` reusable + `example-usage`/`examples/consumer-repo/` thin caller; `@v1` tags only, never `@main`.
- Tests: vitest + `@cloudflare/vitest-pool-workers` (worker); bats (plugin manifest); `docker run` (container).
- Pins: `wrangler` in package.json (mise global install is broken — never rely on it), `devin` via `ARG DEVIN_VERSION` in the Dockerfile, actions/checkout@v6, cloudflare/wrangler-action@v4.

## Run

- `npm ci` then `scripts/gate` — the only build/test entry.
- Local loop (spike/dev): `npx wrangler dev` runs the real container image under local Docker (needs Docker running; wrangler ≥4.136 for `durable_object` policy).
- `docker build -f container/Dockerfile .` / `docker run --rm -e … telstar` for container-local checks.

## Gate (one command, the same for every issue)

`scripts/gate` = `npm run typecheck && npm test && shellcheck scripts/*.sh container/*.sh plugin/sync.sh && plugin/tests/manifest.bats && secrets-scan`

- Slot locks under `<main checkout>/.hackathon/gate.<1..4>.lock` via `/usr/bin/lockf -t 0` (macOS has no `flock`).
- secrets-scan: `git grep -nE '(ghp_|github_pat_|op://|windsurf_api_key *= *[^ ])' $(git rev-list -1 HEAD -- . 2>/dev/null || echo .)`-style check over the tree — fails on real token shapes.
- `scripts/arch-graph` renders `docs/ARCHITECTURE.md`; gate diffs it — stale = red.

## Tests

- `npm test` — vitest (workerd pool for `worker/`); plain vitest fine elsewhere.
- `plugin/tests/manifest.bats` — manifest entries exist + no secret patterns.
- Coverage: vitest `--coverage`, ratchet up never down (starts at the skeleton's level).
- Test names are spec sentences. No fixed sleeps — poll with bounds.

## Placement rules

| Layer / slice | Owns | Never |
|---|---|---|
| `worker/src/` | Hono app, env validation (zod), middlewares (verify-signature → dedup → resolve-container), `routes/review`, the DO class | devin internals, GH review-writing |
| `container/` | Dockerfile, entrypoint, `node:http` listener, `job.ts` (spawn `devin`), `/done` reporting | edge auth, workflow yaml |
| `plugin/` | `rootfs/` mirror of container `$HOME`, `MANIFEST`, `sync.sh`, `tests/` | runtime code |
| `.github/workflows/` | reusable `review.yml` + `ci.yml`(control plane, orchestrator-only) + `deploy.yml`(control plane) | worker/container TS code |
| `examples/consumer-repo/`, `docs/` | caller template, onboarding, ADRs, specs, spikes, shots | runtime code |

- Boundaries: `workflow_call` inputs/secrets is the GitHub-enforced contract; the relay payload schema lives in `worker/src/routes/review.schema.ts` and is THE one contract — container and workflows both follow it.

## Adding a feature (checklist = Scope of every "add X" issue)

- schema/route → zod schema → handler → DO wiring → unit test (workerd) → docs line
- container job step → `container/src/` → job.ts wiring → `docker run` check → test
- plugin file → `plugin/rootfs/…` → `MANIFEST` line → `sync.sh` handles it → bats still green
- workflow change → reusable side → caller template mirrors it → README secrets table updated

## Hot files (touched by every feature — workers never edit them)

- `worker/src/app.ts` route mounting, `package.json`, `wrangler.jsonc`, `plugin/MANIFEST`, README secrets table.
- `CHANGELOG.md` carries `merge=union` in `.gitattributes`. Other hot files: worker leaves a `// TODO(integration):` marker; the squad writes them at integration.

## Machine budget

- Gate concurrency **4** (`gate.<1..4>.lock`). Docker builds serialize on the daemon anyway — spikes budget one at a time.
- `df -h`/`uptime` checked at every tick; lower concurrency when tight.
- `devin -p` squads run under `<root>` (this checkout) via `exec`+`timeout: 0`; worker worktrees `.worktrees/task-<n>` removed on exit.

## Permission bundle

- `.devin/config.json` — exact `Exec(…)` prefixes. Denied → `blocked(permission: …)` → orchestrator adds the prefix, never a worker workaround.
- Notable for this repo: `Exec(docker)` allowed (spikes), `.github/workflows/ci.yml`+`deploy.yml` write-denied (control plane), product workflows are writable (they ARE the deliverable).

## Verification lanes

| Scenario | Lane |
|---|---|
| payload/schema, middleware, DO naming | vitest workerd pool |
| container listener + job spawn | `docker run` local, `container.test` |
| devin auth + `-p` in linux | spike `docs/spikes/devin-container.md` — local `docker run` with sanitized credentials |
| DO→container lifecycle, inactivity timeout | `wrangler dev` local Docker loop → deploy spike after CF auth |
| end-to-end (GHA→Worker→container→review) | canary public repo + example caller; `/done` callback observed |
| secrets safety | `plugin/tests/manifest.bats` + gate secrets-scan + `docker history` |

## Depth checklist (what "done" means per feature)

error handling, empty/loading state, boundary values, logging (to the `/done`/status path — container logs die with the instance), docs line — the scout re-scans every feature against this.

## Distribution

- Consumers: copy `examples/consumer-repo/` contents → set `TELSTAR_SHARED_SECRET` → PRs get reviewed. Or `uses: GeneralD/telstar/.github/workflows/review.yml@v1` directly.
- Deploy: `wrangler deploy` documented; needs Workers Paid + scoped `CLOUDFLARE_API_TOKEN` (scopes: Workers Scripts:Edit + **Containers:Edit** — the template omits Containers:Edit, a real gotcha; the pinned `account_id` in wrangler.jsonc removes the need for Account Settings:Read, verified by an actual `wrangler deploy`).
- Releases: semver tags `v*.*.*`; reusable workflow is pinned by tag/SHA + version comment (supply-chain spec).
- README: hero, 3-step quickstart, Limits (private-repo minutes parity caveat, in plain words).

## External services

- Cloudflare: Workers Paid contracted (Q1 resolved) — `wrangler deploy` verified end-to-end on the account pinned in `wrangler.jsonc`. Credentials: `wrangler login`/API token — user action or existing login state; never pasted into the repo.
- GitHub App `telstar-review[bot]`: registration is a user action → `Q2` (provisional: create it; until then a PAT fallback path exists in code, feature-flagged).
- `TELSTAR_SHARED_SECRET`: generated at deploy; per-consumer-repo Actions secret.
- Devin: `credentials.toml` content → `wrangler secret put DEVIN_CREDENTIALS_TOML` at deploy.
- GitHub Actions: public-repo minutes free — the Copilot-parity constraint rides for free.

## Exemplars (per component, from golden)

- container: `grafana/docker-otel-lgtm` (medium) / ADR `docs/adr/container.md`
  - multi-stage ARG-pinned Dockerfile: `grafana/docker-otel-lgtm/docker/Dockerfile`; entrypoint: `docker/entrypoint.sh`; healthcheck: `docker/healthcheck.sh`; node 2-stage: `open-telemetry/opentelemetry-demo/src/payment/Dockerfile`
- worker: `w3cj/hono-open-api-starter@cloudflare` (medium) + `honojs/examples` (DO binding) / ADR `docs/adr/worker.md`
  - app factory: `w3cj/hono-open-api-starter/src/lib/create-app.ts@cloudflare`; env: `src/env.ts@cloudflare`; middleware: `src/middlewares/@cloudflare`; DO pattern: `honojs/examples/durable-objects/src/index.ts`
- workflows: `cli/cli` + `desktop/gh-cli-and-desktop-shared-workflows` (high) / ADR `docs/adr/workflows.md`
  - thin caller: `cli/cli/.github/workflows/triage-issues.yml`; `workflow_call` + `# Expected triggers:`: `desktop/gh-cli-and-desktop-shared-workflows/.github/workflows/triage-label-incoming.yml`; caller template: `desktop/gh-cli-and-desktop-shared-workflows/example-usage/detect-spam.yml`
- plugin: `grafana/docker-otel-lgtm` bundled-config + `opentelemetry-demo` mirror-tree / ADR `docs/adr/plugin.md`
  - bundled payload + explicit COPY + adjacent bats: `grafana/docker-otel-lgtm/docker/`; mirror convention: `open-telemetry/opentelemetry-demo/src/flagd/`
- consumer-skill: `serverless/examples` per-dir README formula / ADR `docs/adr/consumer-skill.md`
  - `serverless/examples/aws-node-simple-http-endpoint/`
- in-repo exemplars win once they exist: first instance of each kind is built carefully, then copied.

## Dependency grain (one line per major library)

- hono: grain middleware-composed fetch handler / with it: typed `c.env`, route-per-feature / against it: nothing at this scale / era rings: `export default app` on Workers vs `@hono/node-server serve()` in the container — don't mix entry styles
- wrangler + CF Containers/DO: grain wake-on-request edge compute / with it: `ctx.container` native API, named DOs = free dedup / against it: inactivity clock does NOT renew on container work — `setInactivityTimeout` + DO alarm renewal is the spec / era rings: `getByName` naming + `durable_object` scheduling policy is the post-GA pattern; `Container` class and `containers` binding fetch are legacy noise
- devin CLI: grain headless agent runner / with it: `-p`, `credentials.toml` portable / against it: spawns git/gh — no distroless; needs `--respect-workspace-trust false` non-interactively / era rings: `swe-2-1-max` free is an account fact — pin `ARG DEVIN_VERSION`, treat free as config not spec; `--sandbox` OFF in the container (VM is the isolation)
- zod: grain validate-once-at-the-edge / era rings: none
- reusable workflows: grain `workflow_call` contract + thin caller / with it: typed inputs, declared secrets only / era rings: `@<sha> # vX.Y.Z` pin comment is the spec; `secrets: inherit` is noise (scanner-flagged)
- vitest + `@cloudflare/vitest-pool-workers`: grain run inside workerd / era rings: none

## Off-limits

- `.devin/config.json`, `scripts/gate`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` — control plane, orchestrator-only.
- Any path carrying real secrets; `plugin/` must never grow non-review content.

## House style

- `plugin/` is the public-repo boundary: ported content is public-safe by construction; `MANIFEST` is the audit list (doc-invariant-sync applies — every ported invariant re-grepped at destination).
- English everywhere. Conventional commits. No AI attribution trailers. No emoji in files.
- `devin` version and model are config (`ARG`, env), never hardcoded in logic.
