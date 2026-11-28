# telstar consumer

Copy this directory's contents into the root of a repository you want
reviewed. PRs in that repo then get a `telstar-review[bot]` review — the same
trigger surface as Copilot review, running on a self-hosted Devin.

## What you get

- Auto review request when a non-draft PR is opened or marked ready.
- Re-review on demand with a PR comment: `/telstar review`,
  `@telstar review` or `@telstar-review review` (plus `… full review`;
  see `docs/commands.md` in the telstar repo).

## Steps

1. Copy this tree to your repo root — it adds
   `.github/workflows/telstar.yml` and `.devin/skills/telstar/` and
   nothing else.
2. In your repo: **Settings → Secrets and variables → Actions**, add the
   secrets `TELSTAR_URL` (Worker base URL, e.g.
   `https://telstar.<account>.workers.dev`) and `TELSTAR_SHARED_SECRET`
   (the shared HMAC secret from the telstar deploy). Optional variables:
   `TELSTAR_COMMAND` (replace the command words) and `TELSTAR_MODEL` (a
   free `swe-2-1` variant — pick the review effort).
3. Open a PR.

## Expected output

Within ~10 minutes (container cold start included) the PR gets one `COMMENT`
review authored by `telstar-review[bot]` — severity-labelled inline comments
plus a summary body. A clean PR still gets a review saying so; silence
means something is wrong. Commenting `/telstar review` produces another
one.

## Limits

- **Fork PRs are not reviewed.** Forks receive no Actions secrets, so the
  caller skips quietly (a notice on the workflow run, never a failure).
- **Private repos consume Actions minutes.** With the balance exhausted
  the trigger never fires — the same boundary Copilot review has.
- **Draft PRs are skipped** until marked ready for review.
- Full setup detail lives in `docs/onboarding.md` in the telstar repo.
