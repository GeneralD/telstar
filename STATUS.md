# STATUS — telstar (updated 2026-11-28 / tick 1)

## One line

Scaffold on `main` + gate green; issues #1–#9 live; squads launch next; spike #2 (linux devin) runs in-session.

## Since your last message

- npm install unblocked: a mass registry republish ~2026-11-26 tripped `min-release-age=2d`; resolved by pinning `vitest@4.1.10` + `overrides.vite@6.4.5` (rollup-based line — every transitive dep's allowed version satisfies its range). Wrangler stays out of package.json until its chain ages past the cutoff.
- Pre-commit markdownlint: repo config `.markdownlint-cli2.yaml` added; `scripts/arch-graph` emits `markdownlint-disable-file` + no trailing blanks.
- Issues migrated `.config` → telstar as #1–#9 (GitHub blocks private→public transfer; recreated, originals closed with pointers). New: #7 DO-timeout spike, #8 GH App, #9 deploy cutover.
- First push to `main` done (`feat: initial telstar scaffold`).

## Progress

- boring 1/~60 · differentiator 0/3 · bold 0/2 · horizon 0/~9
- edge 0 merged / 0 open · plugin 0/0 · workflows 0/0
- expansion mix (merged): —

## Last tick

- Gate green locally: tsc + vitest 7/7 + shellcheck + secrets-scan + arch-graph.
- Epic [#1](https://github.com/GeneralD/telstar/issues/1) + sub-issues #2–#9 filed.

## Running

- edge: — · plugin: — · workflows: — · in-session: spike #2 prep (colima/docker)

## Smell these (judgment queue, running on provisionals)

- Q1 Cloudflare Workers Paid plan + deploy auth → provisional: assumed yes; deploy waits. "Q1 no" to hold
- Q2 GitHub App `telstar` registration (App ID + private key) → provisional: you create it; PAT fallback kept. "Q2 pat" to switch primary
- Q3 command word → provisional: `/telstar review`, `/telstar full review`. "Q3 <word>" to change
- Q4 same-SHA concurrent triggers → provisional: reject with status comment. "Q4 queue" to queue instead

## Bold additions in flight

- README hero image — mflux local backend (codex imagegen unavailable on this account)

## Recent decisions (4)

- Hono on both runtimes (export-default app on Workers / node-server in container)
- Native DO `ctx.container` API; named DOs = single-flight dedup
- App key stays in the DO layer; 1h installation token minted per job → container env
- vitest/vite pinned to pre-republish versions until the min-release-age window passes

## Latest screen

(none — no UI)
