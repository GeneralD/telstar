# Onboarding a repo to telstar

A reviewed ("consumer") repo needs three things: two Actions secrets and one
caller workflow. The caller's only network job is a single signed POST to the
relay — the review itself runs on the Cloudflare side.

## Prerequisites

- A deployed telstar Worker URL (`https://<worker>.<account>.workers.dev`)
  and its shared secret — the same value deployed as the Worker's
  `TELSTAR_SHARED_SECRET`.
- `GeneralD/telstar` readable at tag `v1` (public repo — nothing to do).

## Steps

1. Copy `consumer/` contents to the repo root. That adds:

   | Path | Purpose |
   |---|---|
   | `.github/workflows/telstar.yml` | The caller — `pull_request` + `issue_comment` → `uses: …/telstar-review.yml@v1` |
   | `.devin/skills/telstar/SKILL.md` | Tells agents in the repo how the review flow and commands work |

   Any path works as long as the workflow lands at
   `.github/workflows/<name>.yml` — the `uses:` ref inside stays
   `GeneralD/telstar/.github/workflows/telstar-review.yml@v1` regardless of
   the caller's filename.

2. Set two Actions secrets (**Settings → Secrets and variables → Actions**):

   | Secret | Value |
   |---|---|
   | `TELSTAR_URL` | Worker base URL — no trailing slash needed, the workflow tolerates one |
   | `TELSTAR_SHARED_SECRET` | The shared HMAC secret. The caller maps it to the reusable workflow's `TELSTAR_SECRET` input — the names differ because the secret is shared by more than this workflow |

3. Open a PR. The `route` job reports `configured=true` and a
   `telstar-review[bot]` `COMMENT` review follows (allow for container cold start).

## The `@v1` pin

Callers pin the reusable workflow by **major tag**: `@v1`. The tag floats —
each `v1.x.y` release moves `v1` to that release's commit, so consumers get
fixes without touching their caller. Tag moves are made by the **release
flow only**; feature work never creates or pushes the tag. Consumers wanting
an immutable pin may instead use `@v1.x.y` or `@<full-sha> # v1.x.y` — a
comment keeps the human-readable version next to the SHA.

## Behavior worth knowing before it surprises you

- **No secrets → quiet no-op.** Fork PRs get no Actions secrets, and a repo
  that skipped step 2 has none. The `route` job logs a `::notice::` and the
  review job is skipped — never a red check. This is the fail-closed path:
  no secret, no POST.
- **Private repo, empty Actions balance → never runs.** GitHub blocks the
  workflow before it starts — identical to Copilot review's gate, accepted
  parity. Public repos ride free.
- **Drafts:** `opened` on a draft fires nothing; `ready_for_review` does.
  Comment commands on a draft PR do fire — an explicit command is explicit.
- **Bots:** bot-authored PRs and bot comments are ignored (also keeps
  `telstar-review[bot]`'s own review output from re-triggering).
- **`issue_comment` needs `pull-requests: read`** on the `route` job — the
  comment payload carries no head SHA, so one `gh api` call resolves it.
  Everything stays seconds of runner time.

## Configuring the command word

One repo variable, `TELSTAR_COMMAND` (Settings → Secrets and variables →
Actions → **Variables**), changes the word everywhere — the caller's comment
filter and the relay's command parse both read it. Setting it replaces the
default set (`/telstar`, `@telstar`, `@telstar-review`) with one custom
word. See `docs/commands.md`.

## Picking the review model

A second repo variable, `TELSTAR_MODEL`, overrides the devin model this
repo's reviews run on. Valid values are the free `swe-2-1` variants —
`swe-2-1`, `swe-2-1-low`, `swe-2-1-medium` (default), `swe-2-1-high`,
`swe-2-1-xhigh`, `swe-2-1-max` — anything else, including the paid
`-lightning` variants, is rejected by the relay schema and the run shows
the 400 in its Actions log. Unset keeps the worker default; the operator's
`DEVIN_MODEL` worker var remains the global fallback behind that.

**Immutable pins move with the caller.** The caller template passes
`model:` unconditionally, so a consumer pinned to `@v1.x.y` or `@<sha>`
must update to the first release whose `telstar-review.yml` declares the
`model` input **at the same time** it adopts this caller — otherwise the
call fails at queue time, variable set or not. The floating `@v1` tag is
immune; only immutable pins need the coordinated bump.

## Onboard order

1. `.config` (private) — deliberately first: it exercises the parity edges
   (private-repo minutes, fork behavior).
2. `sl` — the second repo the local patrol covers.
