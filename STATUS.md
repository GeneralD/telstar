# STATUS — telstar (updated 2026-11-28 / tick 0)

## One line

Run booted: scouts reconciled, skeleton landing, squads start after the contract epic exists.

## Since your last message

- Answers applied: GitHub App identity (telstar[bot]), gate-green auto-merge, scope = deploy + dogfooding.
- CF billing answered: ~$5/mo flat at realistic volume (Workers Paid dominates; usage is cents).
- Provisional taken: CF Paid plan assumed; deploy gated on auth (Q1).

## Progress

- boring 0/~60 · differentiator 0/3 · bold 0/2 · horizon 0/~9
- edge 0 merged / 0 open · plugin 0/0 · workflows 0/0
- expansion mix (merged): —

## Last tick

- (boot) 4 scouts returned: requirements / risk / golden / research. All phases' facts folded into GOALS.md, PRODUCT.md, DECISIONS.md.

## Running

- edge: — · plugin: — · workflows: — · idle: all

## Smell these (judgment queue, running on provisionals)

- Q1 Cloudflare Workers Paid plan + deploy auth → provisional: assumed yes; deploy waits. "Q1 no" to hold
- Q2 GitHub App `telstar` registration (App ID + private key) → provisional: you create it; PAT fallback kept. "Q2 pat" to switch primary
- Q3 command word → provisional: `/telstar review`, `/telstar full review`. "Q3 <word>" to change
- Q4 same-SHA concurrent triggers → provisional: reject with status comment. "Q4 queue" to queue instead

## Bold additions in flight

- none yet — gated on core loop green

## Recent decisions (3)

- Hono on both runtimes (export-default app on Workers / node-server in container)
- Native DO `ctx.container` API; named DOs = single-flight dedup
- App key stays in the DO layer; 1h installation token minted per job → container env

## Latest screen

(none — no UI)
