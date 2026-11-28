# telstar

![status](https://img.shields.io/badge/status-bootstrapping-orange) ![license](https://img.shields.io/badge/license-MIT-blue)

![telstar — a relay satellite beaming a review signal down to a ground station](docs/assets/hero.png)

**A self-hosted Copilot-review relay**: a GitHub Actions ping wakes a
Cloudflare-hosted Devin (`swe-2-1`, medium effort by default — free on this account) running a
review-specialized environment, which posts a rich PR review as `telstar-review[bot]`.

```mermaid
graph LR
  GHA[caller workflow] -->|POST /review + HMAC| W[CF Worker]
  W --> DO[Durable Object: one per PR]
  DO --> C[CF Container: devin -p]
  C -->|Reviews API| GH[GitHub PR]
```

## Status

Bootstrapping under a `hackathon` run — see `GOALS.md`, `PRODUCT.md`,
`STATUS.md`. `consumer/` carries the copy-paste caller and onboarding lives
in `docs/onboarding.md`; commands in `docs/commands.md`.

## Quickstart (target shape)

1. Deploy: `wrangler deploy` (Workers Paid plan required; see
   `docs/deploy.md` for the scoped API token — `Containers:Edit` is **not**
   in the default template).
2. Consumer repo: install the `telstar-review` GitHub App on it — nothing
   else. (The `consumer/` caller workflow + `TELSTAR_URL` /
   `TELSTAR_SHARED_SECRET` secrets remain as an optional trigger for repos
   that need `TELSTAR_MODEL` / `TELSTAR_COMMAND` variables.)
3. Open a PR → a `telstar-review[bot]` review arrives.

## Limits

- Private repos consume Actions minutes — with zero balance the trigger
  never fires (the same constraint Copilot review has; accepted parity).
- Fork PRs get no secrets → the call fails closed.
- Draft PRs are skipped until `ready_for_review`.

## License

MIT — see `LICENSE`.
