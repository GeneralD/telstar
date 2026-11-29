# telstar

## Brief (verbatim)

"cloudflareでコンテナを動かしてそこでdevinのswe2 maxを常駐させたいんだ。これは使い放題のモデルだからね。認証は本機のdevinから移植できるならしてもいいし、あっちでログインし直してもいい。そしてPRを作ったらgithub actionでレビュー依頼を出せるようにしたい。現在copilot pro+でも足りなくなってしまうことがあるから、それと同等の仕組みを作ろうと思う。copilotはprivateリポならactionの残高が切れているとレビューの残高が残っていてもレビューがトリガーできないがpublicリポならできる。それは仕方のないことだと思うのでそこの部分の仕様も揃いていい。これが完了したあと、pr-self-scanの仕組みを綺麗に除去する。付け加えると、devin側にはレビューに特化した、レビューに必要な設定のみを配置するようにしたい。コンテナの中の環境に書き込む。そこの環境づくりは手元の環境から有意義なものを移植し、そこにさらにレビュー特化で足そうと思う。できるだけリッチなレビューをしたいので"

## Vision (one line)

A self-hosted Copilot-review relay: installing the GitHub App wakes a Cloudflare-hosted Devin (free `swe-2-1`, medium effort by default) via PR webhooks — running the owner's own review-specialized environment, which posts a rich PR review as `telstar-review[bot]`. An optional Actions caller remains for per-repo overrides.

## Boring tier

### Triggering and PR lifecycle

- Auto-review on `pull_request` `opened` and `reopened` (non-draft only).
- Review on new pushes (`synchronize`): incremental, covering commits since the last telstar review; full-review fallback.
- `ready_for_review`: drafts skipped while draft, reviewed when marked ready.
- Manual re-review via PR comment command — `<word> review` / `<word> full review` where `<word>` is `/telstar`, `@telstar` or `@telstar-review`; one command per comment.
- One review in flight per PR: named-DO single-flight; same-head-SHA dedup so nothing double-posts.
- Ignore: bot-authored PRs, closed/locked PRs.
- Kill switch to disable auto-feedback per repo (config flag).

### Review output

- Posts via GitHub Reviews API as `telstar-review[bot]` (GitHub App installation token).
- Review type `COMMENT` (v1; APPROVE/REQUEST_CHANGES deferred).
- Severity label on every inline comment (High/Medium/Low).
- ` ```suggestion ` blocks where a fix is concrete.
- Walkthrough/summary of the changeset in the review body.
- Owner's review voice: agent-identity badge + mojiemoji/prestamp conventions.
- Empty-findings state: clean PR still gets a review saying so — silence is indistinguishable from failure.
- Bounded verbosity on large PRs.

### Relay and infrastructure

- `POST /review` on a Cloudflare Worker, HMAC/shared-secret auth, schema-validated.
- Named Durable Object per `{owner}/{repo}#{pr}` → single-flight, container lifecycle (`start`, `setInactivityTimeout`, `monitor`, alarms).
- Container: `node:24-bookworm-slim`, `npm i -g devin@<pin>`, wake-on-request, auto-sleep.
- Devin auth: `credentials.toml` material via `wrangler secret` → `container.start({env})` — never baked into image layers, never logged.
- GitHub auth: App private key in CF secret; installation token minted in the DO and passed to the container — App key never enters the container.
- Repo checkout at PR head SHA inside the container (token-scoped fetch).
- Observability: visible run status on the PR (status comment or check run); `/health`; `wrangler tail` docs; every terminal state posts somewhere (no silent failure).
- Error paths: devin crash, auth expiry, timeout, Worker error → visible PR-side failure.

### Consumer-side

- `examples/consumer-repo/` — copy-paste caller (`uses:` reusable workflow pinned `@v1`), self-contained README.
- Documented secrets per consumer repo (`TELSTAR_SHARED_SECRET`).
- Consumer-side skill documenting onboarding and re-review commands.
- Config surface: trigger events, command word, draft behavior.

### Review-specialized devin environment (plugin)

- `plugin/rootfs/` mirrors container `$HOME`; one `COPY` places the tree.
- Review-only contents: peer-review-derived skill, rules subset (github-markdown, pr-review-conduct, gh-reactions, external-input, link-hygiene…), review-scoped AGENTS.md, prompt template.
- `plugin/MANIFEST` — upstream ref + `source → dest` per file, the sync contract back to `GeneralD/.config`.
- `plugin/sync.sh` re-copies from a dotfiles checkout.
- `plugin/tests/manifest.bats` — every entry exists; no secret patterns (`credentials.toml` values, `op://`, tokens) — the public-repo guard.
- Excludes non-review machinery (no general dev skills, no personal secrets).

### Repo plumbing

- Dockerfile + CI that builds/validates on push; `wrangler.jsonc` checked in.
- Semver tags; release workflow (image build + `wrangler deploy` documented).
- README: architecture diagram, prerequisites (Workers Paid), setup, secrets table, troubleshooting. LICENSE (MIT). CHANGELOG.

### Endgame (tracked, sequenced last)

- After verified parity: remove `pr-self-scan`/`pr-self-watch` in `GeneralD/.config` (launchd bootout, files, hooks entry, AGENTS.md mention, medallion note decision). Lives as an issue there.

## Differentiator

A resident Devin on the **free, unlimited `swe-2-1` family (medium by default, `low`…`max` selectable)** running the owner's **own review-specialized environment** — review persona, conventions, and cost ceiling are owned, not rented per-review from GitHub. Carriers:

1. The relay itself — Copilot-parity UX without Copilot's quota.
2. The plugin — the same review on a stock Devin would be poorer; the curated env is the point.
3. Copilot-parity trigger semantics — same events, same failure modes (drafts skipped, forks fail closed, private+no-minutes can't trigger): a drop-in replacement.

## Bold additions

- `/telstar describe` — PR title/summary/walkthrough on the same relay (Qodo parity, prompt-layer cost only) → provisional: do (after core loop green)
- LGTM/stamp flourish on clean reviews via the ported mojiemoji env — richer than Copilot, nearly free → provisional: do

## Next horizon

- `/telstar ask <q>` — chat replies in review threads. `/telstar implement` — suggestions → pushed commits.
- `@telstar` on an issue → PR (full agent mode).
- Per-repo config file `.github/telstar.toml`; review memory; multi-repo fleet via App installs.
- Risk/effort triage scoring; metrics (reviews/day, findings accepted, cost).
- Public self-host kit: one-click deploy for external users.

## Done criteria

1. `curl https://<worker>.workers.dev/health` → 200.
2. Public test repo + caller workflow: open a PR → within ≤10 min (incl. cold start) one `COMMENT` review by `telstar-review[bot]` with ≥1 inline comment on a valid diff line + summary body with telstar badge.
3. Push a second commit → incremental review of the new commits; no duplicate findings.
4. `/telstar review` → new review; garbage comment → ignored.
5. Draft PR → nothing; ready-for-review → fires.
6. Fork PR → no secrets → fail closed, visibly.
7. Private repo + Actions balance exhausted → workflow never runs (documented parity).
8. In-container: `devin auth status` OK with provisioned credentials; `devin models list` shows the `swe-2-1-*` variants (default `swe-2-1-medium`).
9. Idle → no running container instance (dashboard/`wrangler`).
10. `docker history`/image grep → no credentials/tokens baked.
11. README-only onboarding: fresh repo + caller → first PR reviewed.
12. Evidence screenshot: telstar review showing severity labels, suggestion block, mojiemoji formatting.
13. Cleanup: `.config` has no live `pr-self-(scan|watch)` references; launchd job booted out.
