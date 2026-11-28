---
name: telstar
description: How PR reviews work in this repository — the telstar relay triggers on PR open, pushes to a PR (synchronize), and PR-comment commands, and posts reviews as telstar-review[bot]. Use when asked about review automation, the /telstar or @telstar commands, or why a review did or did not arrive.
---

# telstar in this repo

PRs here are reviewed by **telstar** — a self-hosted review relay. A GitHub
Actions caller (`.github/workflows/telstar.yml`) POSTs each eligible PR event
to a Cloudflare Worker, which runs a review-specialized Devin and posts the
result as a `telstar-review[bot]` GitHub review (type `COMMENT`).

## Triggers

- **Auto:** opening a non-draft PR, marking a draft ready for review, or
  pushing new commits (`synchronize`).
- **Manual:** comment on a PR — the comment must *start* with the command,
  using any of the three words `/telstar`, `@telstar`, `@telstar-review`:
  - `… review` — review the current head (incremental since the last
    telstar review, with full-review fallback)
  - `… full review` — re-review the whole changeset

The command words are configurable via the repo variable `TELSTAR_COMMAND`
— setting it replaces all three defaults with one custom word. One command
per comment; bot comments are ignored.

The review model is configurable via `TELSTAR_MODEL` — a free `swe-2-1`
variant (`swe-2-1`, `-low`, `-medium`, `-high`, `-xhigh`, `-max`); unset
keeps the worker default, and anything else fails the run with a 400 in
the Actions log.

## When a review does not arrive

Check, in order:

1. The `telstar` workflow run under **Actions** — a `route` job notice saying
   "telstar not configured" means the secrets are missing (expected on fork
   PRs; fork PRs are never reviewed).
2. Draft PRs fire nothing until `ready_for_review`; bot-authored PRs are
   skipped.
3. Secrets `TELSTAR_URL` + `TELSTAR_SHARED_SECRET` under Settings → Secrets
   and variables → Actions.
4. Onboarding/troubleshooting detail: `docs/onboarding.md` in the
   `GeneralD/telstar` repo.
