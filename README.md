# telstar

![status](https://img.shields.io/badge/status-bootstrapping-orange) ![license](https://img.shields.io/badge/license-MIT-blue)

![telstar — a relay satellite beaming a review signal down to a ground station](docs/assets/hero.png)

**A self-hosted Copilot-review relay**: the `telstar-review` GitHub App's
webhook wakes a Cloudflare-hosted Devin (`swe-2-1`, medium effort by default — free on this account) running a
review-specialized environment, which posts a rich PR review as `telstar-review[bot]`.
Onboarding a repo is just installing the App — no workflow file, no secrets
in the consumer repo (the Actions caller remains as an optional trigger for
repo variables).

```mermaid
graph LR
  APP[GitHub App webhook] -->|POST /webhook + HMAC| W[CF Worker]
  GHA[caller workflow<br/>optional] -->|POST /review + HMAC| W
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

- The webhook path runs no Actions at all — private repos cost no
  Actions minutes, and unsigned/out-of-policy traffic is dropped for free.
- On the webhook path, PR authors and command commenters are spend-gated to
  OWNER/MEMBER/COLLABORATOR — an external contributor's PR or `/telstar`
  comment never starts a billed container.
- Draft PRs are skipped until `ready_for_review`.

## License

MIT — see `LICENSE`.
