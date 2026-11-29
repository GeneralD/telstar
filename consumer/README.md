# telstar consumer

Repositories get a `telstar-review[bot]` review on each PR — the same
trigger surface as Copilot review, running on a self-hosted Devin.

## Setup — install the GitHub App

Installing **telstar-review** on a repo (or "All repositories" on the
account) is the whole setup — no files, no secrets. GitHub webhooks
wake the relay on every eligible PR event.

## Optional — Actions caller

This directory is the *optional* caller path, needed only to use the
repo variables `TELSTAR_COMMAND` (replace the command words) and
`TELSTAR_MODEL` (pick a free `swe-2-1` review effort) — per-repo
overrides the webhook path does not read. Copy this tree to the repo
root (`.github/workflows/telstar.yml` + `.devin/skills/telstar/`), then
in **Settings → Secrets and variables → Actions** add `TELSTAR_URL`
(Worker base URL) and `TELSTAR_SHARED_SECRET` (the shared HMAC secret
from the telstar deploy).

## What you get

- Auto review request when a non-draft PR is opened or marked ready,
  and on pushes (`synchronize`).
- Re-review on demand with a PR comment: `/telstar review`,
  `@telstar review` or `@telstar-review review` (plus `… full review`;
  see `docs/commands.md` in the telstar repo).

## Expected output

Within ~10 minutes (container cold start included) the PR gets one `COMMENT`
review authored by `telstar-review[bot]` — severity-labelled inline comments
plus a summary body. A clean PR still gets a review saying so; silence
means something is wrong. Commenting `/telstar review` produces another
one.

## Limits

- **External contributors' PRs are not reviewed.** On the webhook path the
  PR author's `author_association` must be `OWNER`/`MEMBER`/`COLLABORATOR`;
  on the Actions path forks simply receive no secrets.
- **Webhook path: comment commands are spend-gated** the same way.
- **Actions path consumes Actions minutes.** With the balance exhausted
  the trigger never fires — the same boundary Copilot review has.
- **Draft PRs are skipped** until marked ready for review.
- Full setup detail lives in `docs/onboarding.md` in the telstar repo.
