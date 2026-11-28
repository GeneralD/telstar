# ADR: workflows

- recommended: `cli/cli` + `desktop/gh-cli-and-desktop-shared-workflows` (confidence: high)
- runner-up: `vercel/turborepo` (same-repo reuse only)

Exact topology match, demonstrated in production: telstar IS the
shared-workflows repo — consumers get one thin caller whose single job is
a bare `uses: GeneralD/telstar/.github/workflows/review.yml@v1` with `if:`
routing covering `pull_request` and `issue_comment` bodies starting
`/telstar` on a PR (`github.event.issue.pull_request`). Reusable side:
`workflow_call` with typed `inputs:` and `secrets: {TELSTAR_SHARED_SECRET:
required}` — undeclared secrets can't leak in — plus the
`# Expected triggers:` header and `@<full-sha> # vX.Y.Z` pinning
convention. The shared repo's `example-usage/` of copy-paste callers is
telstar's caller-template deliverable. Keep the reusable body a single
POST step on `ubuntu-latest` — the CF side owns the real work, which is
also what keeps Actions-minute usage negligible on public repos.

- reference paths:
  thin caller: `cli/cli/.github/workflows/triage-issues.yml`
  `issue_comment` trigger: `cli/cli/.github/workflows/triage-scheduled-tasks.yml`
  `workflow_call` + `# Expected triggers:`: `desktop/gh-cli-and-desktop-shared-workflows/.github/workflows/triage-label-incoming.yml`
  secrets contract: `desktop/gh-cli-and-desktop-shared-workflows/.github/workflows/triage-detect-spam.yml`
  caller template: `desktop/gh-cli-and-desktop-shared-workflows/example-usage/detect-spam.yml`
- Skip: agentics/gh-aw compiled-workflow pipeline, per-trigger caller
  split, job outputs/environment plumbing, compute beyond the POST.
