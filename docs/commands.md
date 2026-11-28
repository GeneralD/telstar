# telstar command surface

Two surfaces — automatic PR events and PR-comment commands — arriving over
two transports: the GitHub App's **webhook** stream (`POST /webhook`, the
primary path) and the optional Actions caller (`POST /review`). Both map
onto the same relay contract and the same per-PR runner.

## Automatic triggers

| Event | Condition | Result |
|---|---|---|
| `pull_request` `opened` | non-draft, non-bot author, `OWNER`/`MEMBER`/`COLLABORATOR`, in author policy | review request |
| `pull_request` `ready_for_review` | same | review request |
| `pull_request` `synchronize`/`reopened` | same | review request (same-head skips) |
| `pull_request` (draft `opened`) | — | skipped; nothing fires until ready |
| PR by a bot | — | skipped |
| PR by an external contributor | — | webhook path: ignored — an outside fork PR must not start a billed container |
| PR author outside the owner's policy | — | webhook path: ignored |
| fork PR (Actions path) | — | no secrets → quiet skip (`::notice::` on the run) |

## Comment commands

Post a comment **on a PR** whose body *starts with* the command. One command
per comment; anything else in the body is ignored. Bot comments never match.
On the webhook path the commenter must also be the repo's `OWNER`, `MEMBER`,
or `COLLABORATOR` — a signed delivery proves the comment is real, not that
the commenter may spend the review budget.

The command word may be `/telstar`, `@telstar`, or `@telstar-review`
(the GitHub App's slug — that form renders as a real mention, like
`@codex review`):

| Command | `command` sent to relay | Effect |
|---|---|---|
| `/telstar review` · `@telstar review` · `@telstar-review review` | `review` | Review the current head — incremental since the last telstar review, full-review fallback |
| `/telstar full review` · `@telstar full review` · `@telstar-review full review` | `full-review` | Re-review the whole changeset |

Reserved (relay schema already accepts, not wired to a command yet):
`/telstar describe` → `describe`.

## Changing the command word

The three default words are a set, and one Actions **variable** —
`TELSTAR_COMMAND` in the consumer repo (Settings → Secrets and variables →
Actions → Variables) — replaces ALL of them with a single custom word.
Both sides read it — the caller's comment filter
(`vars.TELSTAR_COMMAND || …`) and the reusable workflow's command parse —
so one variable changes the grammar consistently. The two sub-commands
(`review`, `full review`) are fixed.

The default deliberately avoids `/devin review`, which belongs to the
official Devin GitHub App.

## Picking the review model

The sibling variable `TELSTAR_MODEL` selects the devin model per repo —
one of the free `swe-2-1` variants; anything else gets a `400` from the
relay and the run fails visibly in Actions. Details:
`docs/onboarding.md` § "The Actions caller — optional trigger only".

## What a command becomes

The reusable workflow derives `event` and `command` from the trigger context
and POSTs the relay contract (`worker/src/routes/review.schema.ts`):

| Trigger | `event` | `command` |
|---|---|---|
| `pull_request` any type | the event `action` (`opened`, `ready_for_review`, …) | — |
| `issue_comment` matching the word | `command` | `review` or `full-review` |

`event` is the raw `pull_request` action, so it must stay inside the
schema enum (`opened`, `reopened`, `synchronize`, `ready_for_review`,
`command`). Adding other caller types (e.g. `labeled`) sends a value the
relay rejects with `400` — the schema's review actions cover the
review-relevant triggers, so the constraint only bites custom
extensions.

The relay answers `202` and reviews asynchronously; the review lands on the
PR as a `telstar-review[bot]` GitHub review of type `COMMENT`. A `4xx`/`5xx` from
the relay fails the workflow run — a visible failure beats a silent one.
