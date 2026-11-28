# STATUS — telstar (updated 2026-11-28 / tick 2)

## One line

Plugin + workflows merged; spike #2 GO (linux devin posts real reviews); edge squad mid-flight; CF contracted — deploy path open.

## Since your last message

- **Spike #2 closed: GO** — container posted a real review on PR #10 as `yumejustice+devin`; credentials transplant works, creds must land in a writable home (entrypoint copies), `GH_TOKEN` env alone auths gh, headless flags fully non-interactive.
- **Plugin merged** (#12): review-specialized env in `plugin/rootfs/` — peer-review verbatim + rules subset + `swe-2-1-max` pin + deny-guard; `.devin/rules` symlink matches what devin actually reads (`~/.devin/rules`, NOT `~/.config/devin/rules`). jq-in-image noted for container.
- **Workflows merged** (#11): reusable `telstar-review.yml` + thin callers + consumer assets + onboarding docs. Fixed a real design bug mid-merge: `uses: @v1` dies at queue time before `if:` can fail closed → self caller uses `./` local ref.
- Copilot cancelled (quota problem moot); **Cloudflare Workers Paid contracted** → Q1 resolved, deploy unblocked pending `wrangler` availability + `wrangler whoami`.
- Both edge/workflows squads hit the free-model rate limit mid-run (~3min window, retryable); workflows finished via merge takeover, edge relaunched on the same worktree.
- Hero image shipped via mflux + ImageMagick wordmark (model kept dropping the 's' in "telstar" — typeset it instead).

## Progress

- boring 2/~60 · differentiator 0/3 · bold 0/2 · horizon 0/~9
- edge 0 merged / 0 open · plugin 1/0 · workflows 1/0
- expansion mix (merged): —

## Last tick

- PRs merged: #11 workflows, #12 plugin. Issue #2 closed with findings.
- Dockerfile fixed on main: npm symlink dereference + `/home/node` ownership.

## Running

- edge: feat/edge worktree — ReviewRunner DO + ctx.container + GH App JWT minting, second session
- plugin: done · workflows: done · in-session: monitoring + merge takeover

## Smell these (judgment queue, running on provisionals)

- ~~Q1 Cloudflare Workers Paid~~ → resolved: contracted
- ~~Q2 GitHub App~~ → resolved: `telstar-review` (App ID 5962270) created + installed on telstar; key at `~/.local/state/telstar/` (PKCS#8 copy for the Worker)
- Q3 command word → provisional: `/telstar review`, `/telstar full review`. "Q3 <word>" to change
- Q4 same-SHA concurrent triggers → provisional: reject with status comment. "Q4 queue" to queue instead

## Bold additions in flight

- none — core loop first

## Recent decisions (5)

- Hono on both runtimes; native `ctx.container` DO API; named DOs = single-flight dedup
- App key in DO layer; 1h installation token minted per job → container env
- vitest/vite pinned pre-republish until the min-release-age window passes
- Plugin env mirrors the machine layout: `.devin/rules` symlink so both read paths resolve
- Self caller `uses: ./` local ref — unresolvable external refs die before `if:` runs

## Latest screen

`docs/assets/hero.png` in README.

## Live

Deployed to a `<worker>.<account>.workers.dev` host (Workers Paid plan). The account ID is pinned in `wrangler.jsonc`; the hostname itself is not committed — the repo is public and it embeds an account name.
