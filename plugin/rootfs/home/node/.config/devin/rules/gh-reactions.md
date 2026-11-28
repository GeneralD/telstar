---
description: "Reaction conventions for GitHub review work — which emoji when, the gh reaction wrapper's target flags, and how to fetch and resolve review threads correctly. Load when starting a review, replying to or reacting on review comments, or resolving threads."
trigger: model_decision
---

# GitHub Reactions — react when you review, reply, or approve

You are about to review, fetch, or post a PR/issue review or comment. Pair
the text action with a GitHub emoji reaction so the author gets an immediate,
low-noise signal — a 👀 the moment you start, a 👍 on a suggestion you adopt.
A reaction never *replaces* a required text reply (a verdict, a reply that
needs reasoning); it sits alongside it. This is the full convention — the
always-on essence is in CLAUDE.md.

## Post through `gh reaction` — never hand-roll `gh api .../reactions`

GitHub exposes reactions through **two** APIs with a gotcha: issue/PR bodies
and comments take a REST POST with a *lowercase* content value (`eyes`, `+1`),
while a top-level **review body** has no REST endpoint and is reactable only
via GraphQL `addReaction` (UPPERCASE enum). The `gh reaction` wrapper
(`gh/bin/gh-reaction`, wired as a `gh` alias) picks the right API + spelling
from the target flag, so you just name the target and the emoji:

```bash
gh reaction -R <owner>/<repo> --pr <number> eyes            # PR body (issue body: --issue)
gh reaction -R <owner>/<repo> --comment <id> +1             # conversation / issue comment
gh reaction -R <owner>/<repo> --inline <id> +1              # PR inline review comment (.id from pulls/<n>/comments)
gh reaction -R <owner>/<repo> --review <id> --of-pr <n> eyes  # top-level review body (resolves node id)
gh reaction -R <owner>/<repo> --review-node <node_id> eyes    # review body by GraphQL node id directly
```

- Emoji is **case-insensitive** and accepts either spelling — `eyes`/`EYES`,
  `+1` / `thumbsup` / `👍` all resolve per target.
- `-R`/`--repo` defaults to the current repo; pass it explicitly in skills and
  subagents that operate on an arbitrary `<owner>/<repo>`.
- A **review body** needs the owning PR to resolve its node id: `--review
  <databaseId> --of-pr <n>` (the wrapper does the lookup), or `--review-node
  <node_id>` if you already have it. Review bodies (incl. most CodeRabbit /
  Copilot summary reviews) **are** reactable — don't skip them just because
  REST `/pulls/.../reviews/<id>/reactions` 404s; the wrapper does the GraphQL.
- **Idempotent**: re-adding the same reaction never duplicates (GitHub returns
  the existing one), so retries and re-runs are safe.
- **Remove**: add `--remove` (aliases `--undo` / `--rm` / `-d`) with the same
  target + emoji — e.g. `gh reaction --remove --pr <n> eyes`,
  `gh reaction --remove --review <id> --of-pr <n> +1`. Works on every surface
  (drops the viewer's reaction via GraphQL `removeReaction`); removing one that
  isn't there is a harmless no-op.
- Run `gh reaction --help` for the raw REST/GraphQL surfaces under the hood.

## Which reaction, when

| Value | Emoji | Use when |
|---|---|---|
| `eyes` | 👀 | You **started** reviewing a PR / addressing a comment — "seen, on it" |
| `+1` | 👍 | You **agree** with or **adopted** a suggestion; a neutral, professional approve |
| `heart` | ❤️ | Genuine appreciation of craft |
| `hooray` | 🎉 | A milestone reached / work completed — celebratory, use sparingly |
| `rocket` | 🚀 | Shipped / deployed — use sparingly |

(`-1` 👎, `laugh` 😄, `confused` 😕 are valid `content` values but rarely the
right tone for review work.)

## Don't over-react

- React only where it carries signal — the comments you are actually
  addressing, the PR you are actually reviewing. Never blanket-react a thread.
- React on **bot / AI** comments (CodeRabbit, Copilot, …) the same as on a
  human's — do **not** skip them. Two reasons: the reaction is also read by
  **third-party humans** watching the thread (the comment author is not the
  only audience), and engineering treats AI and human contributors
  **equally** — withholding a courtesy purely because the author is AI is
  itself a slight. (The separate *re-request-review* skip for bots stays:
  bots auto-retrigger on push, so re-requesting is redundant — a redundancy
  optimization, not disrespect.)
- `👍` means **adopted in this PR** — reserve it for `fixed` / `test added`
  (and meta-actions you performed). `deferred` does **not** get a 👍: the
  finding is punted to a follow-up issue, so a 👍 would overstate adoption —
  the `action: deferred` badge plus the issue link is the signal.
- `by design` / `wontfix` outcomes need words, not a 👍 — don't use a reaction
  to dodge a needed reply.
- The reaction is courtesy on top of the real work, never a substitute for it.

## Resolving threads & fetching bot reviews

A reaction is courtesy; **resolving** a thread is a claim that the finding is
handled. Get the fetch and the resolve right, or you silently mislead everyone
watching the PR.

- **Resolve only threads you actually addressed.** Never run a blanket
  "resolve every unresolved thread" pass over a PR — a new review can land
  between your fetch and your resolve, so the sweep marks *unaddressed*
  findings resolved. Fetch each thread, map it to a disposition
  (`fixed` / `deferred` / `by design`), and resolve exactly those. Real cost:
  a blanket sweep once resolved four unaddressed Codex P1/P2 findings the
  instant Codex's late review landed; they had to be un-resolved
  (`unresolveReviewThread`) and re-triaged.
- **Bot reviews arrive late and re-review on every push.** Codex
  (`chatgpt-codex-connector`) typically posts its inline findings *tens of
  minutes* after PR creation, and re-reviews each new commit. Do **not**
  conclude "the bot is absent" from one early check and merge on the other
  reviewer alone. Before merging a PR that expects both bots, re-fetch inline
  comments — and re-fetch again after every fix push, since the bot re-reviews
  the new commit and may add findings.
- **Bot login differs by API surface.** REST (`/pulls/<n>/comments`) reports
  `.user.login` = `chatgpt-codex-connector[bot]` (with the `[bot]` suffix);
  GraphQL `reviewThreads(...).author.login` = `chatgpt-codex-connector` (no
  suffix). An exact-match filter written for one form silently returns **zero**
  against the other. Match bot comments by substring
  (`… | ascii_downcase | contains("codex")`) or normalize the `[bot]` suffix
  before comparing.
