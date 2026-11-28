---
description: "Formatting contract for GitHub-facing text — badge catalog, agent-identity badge, reaction conventions, LGTM images, sanitizer-safe HTML, details folding. Load when composing PR or issue bodies, review comments and replies, release notes, or running gh create/edit/comment/review commands."
trigger: model_decision
---

# GitHub Markdown — Full Formatting Reference

Loaded on demand when composing GitHub content (PR / issue bodies,
review comments, replies, releases). The always-on essence — the
mandatory agent-identity badge and the single-line badge rule — lives in
`devin/AGENTS.md` (§ Git & GitHub); this file carries the exhaustive
catalog so it does not sit in every session's context.

Covers: the full badge catalog (issue / PR / review-reply families +
format examples), LGTM images for approve reviews, sanitizer-safe HTML
notation, and collapsible `<details>` sections.

---

## Badges — Full Catalog

### Issue Badges

Select badges based on issue type. Place them at the top of the body,
one blank line before the description.

#### Feature / Enhancement

| Badge | Values | Color rule |
|-------|--------|------------|
| `type` | `feat` / `enhance` / `refactor` / `docs` / `chore` | `blue` |
| `priority` | `critical` / `high` / `medium` / `low` | red → orange → yellow → green |
| `complexity` | `trivial` / `moderate` / `complex` / `architect` | green → yellow → orange → red |
| `estimate` | `~50 lines` / `~200 lines` / `~500 lines` | green(<100) → yellow(<300) → orange(<500) → red(500+) |
| `max lines` | `100` / `200` / `400` | matches estimate color scale |
| `AI` | `auto` / `assisted` / `pair` / `manual` | green → blue → yellow → orange |
| `platform` | `iOS` / `Android` / `Web` / `CLI` / `cross` | `blue` |
| `depends on` | `#123` | `grey` |

- `AI: auto` — Copilot / Claude single-shot can handle it
- `AI: assisted` — AI writes most of it, human reviews and adjusts
- `AI: pair` — interactive collaboration with AI
- `AI: manual` — human-driven, AI assists marginally

#### Bug

| Badge | Values | Color rule |
|-------|--------|------------|
| `type` | `bug` | `red` |
| `severity` | `critical` / `major` / `minor` / `cosmetic` | red → orange → yellow → green |
| `impact` | `all%20users` / `subset` / `edge%20case` | red → orange → yellow |
| `reproducibility` | `always` / `sometimes` / `rare` | red → orange → yellow |
| `priority` | (same as feature) | (same) |
| `AI` | (same as feature) | (same) |
| `workaround` | `exists` / `none` | green / orange |
| `data loss` | `yes` / `no` / `possible` | red / green / yellow |
| `depends on` | `#123` | `grey` |

### PR Badges

Place at the top of the PR body, one blank line before the summary.

| Badge | Values | Color rule |
|-------|--------|------------|
| `type` | `feat` / `fix` / `refactor` / `docs` / `chore` / `test` | `blue` |
| `breaking` | `yes` / `no` | red / green |
| `scope` | free text (e.g. `auth`, `api`, `ui`) | `blue` |
| `diff` | `+142%20--30` | `green` for net add, `red` for net delete, `yellow` for balanced |
| `files` | count (e.g. `3%20files`) | green(<5) → yellow(<15) → orange(<30) → red(30+) |
| `tests` | `passing` / `added` / `none` / `failing` | green / green / yellow / red |
| `migration` | `required` / `none` | orange / green |
| `status` | `draft` / `ready` / `blocked` | yellow / green / red |
| `review` | `quick%20look` / `thorough` / `domain%20expert` | green → yellow → orange |
| `estimate vs actual` | `~200%20→%20+180` | green(within 20%) → yellow(within 50%) → red(50%+) |
| `depends on` | `#123` | `grey` |

- `review` — signals review effort: `quick look` for trivial changes,
  `domain expert` when specialized knowledge is required
- `estimate vs actual` — compares estimated lines from the issue with
  actual diff stats, useful for calibrating future estimates

### Review Comment Response Badges

When replying to PR review comments, prepend an action badge to signal
the response type at a glance. The agent-identity badge leads the badge row
(see § Agent Identity Badge), then the action badge — all on one line — then a
blank line, then the explanation:

```text
![agent](https://img.shields.io/badge/agent-devin-5C5CF0) ![action](https://img.shields.io/badge/action-fixed-green)

Fixed in abc1234.
```

| Badge | Meaning | Color |
|-------|---------|-------|
| `action: fixed` | Addressed as suggested | `green` |
| `action: by design` | Intentional — proven by test or docs | `blue` |
| `action: test added` | Missing coverage, test added | `purple` |
| `action: deferred` | Out of scope, tracked in a new issue | `yellow` |
| `action: wontfix` | Intentionally kept as-is (must include reason) | `grey` |

### Format Examples

**REMINDER: All badges MUST be on a single line (no line breaks).**

```markdown
<!-- Feature Issue -->
![type](https://img.shields.io/badge/type-feat-blue) ![priority](https://img.shields.io/badge/priority-high-orange) ![complexity](https://img.shields.io/badge/complexity-moderate-yellow) ![estimate](https://img.shields.io/badge/estimate-~200%20lines-yellow) ![AI](https://img.shields.io/badge/AI-assisted-blue)

<!-- Bug Issue -->
![type](https://img.shields.io/badge/type-bug-red) ![severity](https://img.shields.io/badge/severity-major-orange) ![impact](https://img.shields.io/badge/impact-all%20users-red) ![reproducibility](https://img.shields.io/badge/reproducibility-always-red) ![workaround](https://img.shields.io/badge/workaround-none-orange)

<!-- Pull Request -->
![type](https://img.shields.io/badge/type-feat-blue) ![breaking](https://img.shields.io/badge/breaking-no-green) ![scope](https://img.shields.io/badge/scope-auth-blue) ![diff](https://img.shields.io/badge/diff-+142%20--30-green) ![tests](https://img.shields.io/badge/tests-added-green) ![review](https://img.shields.io/badge/review-thorough-yellow)

<!-- Review comment reply — always leave a blank line between badge and body -->
![action](https://img.shields.io/badge/action-fixed-green)

Fixed in [abc1234](https://github.com/OWNER/REPO/commit/abc1234567890abcdef1234567890abcdef123456).

![action](https://img.shields.io/badge/action-by%20design-blue)

This is intentional. Verified by `test_xxx`.

![action](https://img.shields.io/badge/action-test%20added-purple)

Coverage was missing — added in [abc1234](https://github.com/OWNER/REPO/commit/abc1234567890abcdef1234567890abcdef123456).

![action](https://img.shields.io/badge/action-deferred-yellow)

Out of scope for this PR. Tracked in #789.

![action](https://img.shields.io/badge/action-wontfix-grey)

Keeping as-is for performance reasons. Details: ...
```

### Guidelines

- Badge selection is contextual — include only what is relevant, skip
  badges that add no information (e.g. `migration: none` on a docs PR)
- When data is available programmatically (diff stats, file count),
  compute values automatically rather than guessing
- Color is semantic, not decorative — follow the color conventions above
  so readers build intuition over time
- Keep badge order consistent: type → severity/priority → size/scope →
  AI/review → dependencies
- **Always link commit hashes as markdown links, never bare text.** Use
  `[<short>](https://github.com/<owner>/<repo>/commit/<full-sha>)` —
  short hash (7–10 chars) as display, full 40-char SHA as target. Bare
  hashes are invisible in email/notification views and not reliably
  auto-linked across contexts. Resolve the full SHA with
  `gh api repos/<owner>/<repo>/commits/<short> --jq .sha` if only the
  short form is known. This applies to all GitHub-visible text: PR
  bodies, issue bodies, review replies, cross-links.

---

## LGTM Images for Approve (via `make-image` skill)

When posting an **`approve`** PR review (i.e., LGTM-ing someone
else's PR), use the **`make-image` skill** to generate a celebratory
image tailored to the PR's content and embed it at the top of the
review summary body. The skill picks the backend itself (`auto`): the
local mflux backend first, which is free and keeps a PR-specific prompt
on this machine, then Codex in ChatGPT-OAuth mode. Codex is an optional
extra, so a machine without a Codex plan still gets the image from the
local backend once its weights are cached.

**Hard rules:**

- **LGTM imagery is approve-only.** No LGTM images on `comment` /
  `request-changes` verdicts, no LGTM images in reply comments to
  someone else's review (you don't normally LGTM a review — you
  LGTM the PR by approving it).
- **Strongly prefer a prompt tailored to the PR's content** (subject,
  theme, scope) over a generic "LGTM" graphic — a review that
  visually matches the diff lands better than a stock image. How much
  of the PR a prompt may carry depends on the backend, and the skill
  decides that.

### When to generate

Generate when **all** of these are true:

- Verdict is `approve` (clean OR with nitpicks only — not `comment` /
  `request-changes`)
- The `make-image` skill finds a usable backend: the local one, or Codex
  logged in via ChatGPT OAuth (NOT API-key mode — that would bill the
  user). With the local backend available, never ask the user anything
  about it.
- The user has not declined images for the current session/batch
- The PR content is not in the do-not-decorate list (security advisories,
  legal/compliance fixes, post-incident apologies)

Skip silently when no backend is usable — don't ask the user to set one
up mid-review.

When the local backend is not the one in use, the prompt goes to an
external service. Allow that only when the PR's repo is in the user's own
namespace, derived from the reviewed PR's own `$owner/$repo`, never from
the checkout:

```bash
owner_login=$(gh api "repos/$owner/$repo" --jq .owner.login)
me=$(gh api user --jq .login)
[ -n "$owner_login" ] && [ "$owner_login" = "$me" ]   # an empty lookup is "not mine"
```

For any other repo (an organization's, or another person's), skip the
image instead.

### How to compose the prompt

Read the PR title, body summary, and changed-files list (not the title
alone), then pick ONE focal object that the diff actually does or
changes:

| PR theme | Visual cues |
|---|---|
| Feature add / new endpoint | builder/architect motif, shiny new piece slotting into place |
| Bug fix | repair motif — wrench, bandage, healed crack, "fix" symbolism |
| Refactor / cleanup | broom, polish, organized shelves, "before vs after" composition |
| Test coverage | safety net, shield, microscope, magnifying glass |
| Performance | speed lines, rocket, lightning, "fast" motion |
| Docs / API specs | scroll, book, signpost, helpful guide character |
| Dependency bump | upgrade arrow, version-up motif, secure padlock for security bumps |
| Security fix | shield, lock, vault, defensive posture |
| UI / visual | the actual feature rendered playfully |
| Cross-repo / paired | two pieces clicking together (puzzle, handshake, bridge) |

Compose it in the order the chosen backend's adapter asks for, with
these LGTM specifics (evidence: a 12-candidate local-backend grid plus a
blind caption check, 2026-10-27 — the recognizable motif carried the
theme every time, an invented PR-specific prop never did):

- **The motif is the hero.** Render the table's focal object big enough
  to read at thumbnail size — do not shrink it into a mascot's hand. A
  wrench reads as "fix" and a padlock as "security" with no mascot at
  all; an invented prop (an hourglass for a race-condition fix) reads as
  nothing
- **A mascot is optional, and never a prop-stand.** Drop it entirely
  (object + "LGTM" compositions work), or show it acting on the motif —
  tightening a bolt, turning a key — rather than holding it up. When it
  appears it may change per PR (a mechanic squirrel, a guard owl): the
  series identity comes from the "LGTM" wordmark, the palette, and the
  composition family, not from one recurring character
- **"LGTM" is the ONLY text** — never the PR title, a path, a version
  string, or any other identifier. It can sit on a plain sign or ribbon
  the subject holds, a banner across the frame, or be the composition
  itself as large poster lettering with the motif as a faint background
  pattern; in every form it is spelled exactly and fully inside the
  frame. Poster lettering is the boldest option but carries the theme
  most weakly, so prefer it when the diff's story is generic
- **Style varies per PR — there is no single house style.** Flat vector
  or soft cel shading stays the safe default (avoids photoreal uncanny
  valley), but isometric, minimal line art, editorial, and duotone
  poster are all in rotation. Key the palette to the PR type (warm teal
  and orange for a bug fix, calm blue and mint for a refactor)
- 1024x1024 (square), about 2.5 minutes on the local backend

Examples (adapter order, "LGTM" is the only text, no identifiers).

Bug fix on the local backend, motif as hero with no mascot:

> "A large polished silver wrench standing upright, centered and fully
> visible, two small orange sparkles beside it, plain teal background,
> flat vector illustration, a white ribbon banner across the bottom with
> the word "LGTM" in bold dark navy sans-serif letters, no other text"

Security dependency bump on an external backend, theme only, action
scene:

> "A small friendly robot mascot turning a giant golden key in a large
> padlock, a white pennant flag overhead with the word "LGTM" in bold
> navy letters, plain pale mint background, flat vector illustration,
> bright and cheerful, no other text"

Open the PNG before embedding it: "LGTM" spelled exactly and fully
inside the frame, the focal object recognizable, no other text. If it
still fails after the skill's retries, post the review without the
image.

### Hosting the image (so it actually renders in the review)

GitHub markdown can't render local file paths or `data:` URIs. The
image needs a fetchable URL — but **the hosting target is gated by an
absolute privacy rule**.

#### ⚠ ABSOLUTE RULE — never upload anything sensitive to a public host

**Public image and file hosts are off-limits, period.** Do not upload
images, screenshots, diagrams, or any other artifact to a third-party
public host of any kind — not as a primary route, not as a fallback,
not for "just this once." Once an artifact reaches a public host it
is effectively permanent, publicly indexable, and beyond recall;
search engines, archives, and caches preserve it even after
"deletion."

This rule covers anything that:

- Originates from, or can be used to infer the existence/scope/content
  of, a private repository or other non-public source
- Contains code, paths, identifiers, commit/branch/PR text, or any
  excerpt from a private repo
- Shows internal product names, service names, organization names,
  customer names, internal URLs, or internal terminology
- Captures UIs, dashboards, logs, configs, error messages, or
  diagrams from non-public systems
- Holds credentials, tokens, keys, customer data, employee names,
  real email addresses, or any PII
- Reveals which private project is being worked on right now — the
  act of uploading is itself a signal

There is no "probably fine." When in doubt, do not upload. This
overrides any convenience benefit of embedding the image.

#### What this rule does NOT cover — GitHub's own attachment host

The ban targets **third-party public hosts** — imgur, pastebin, public
object-storage buckets, image CDNs, and the like — where an upload is
world-readable and beyond recall. It does **not** cover GitHub's own
`user-attachments` storage. That host is operated by GitHub itself and
serves a private-repo upload only to users who can already see the repo
(visibility-scoped) — verified: an anonymous fetch of a private-repo
asset returns HTTP 404. So it is not a third-party public host. The
composer-drop automation in route #1 below (and its manual drag-drop
fallback) therefore does NOT violate this rule — both go through
GitHub's own visibility-scoped host, not a public one. Do not
self-block on route #1: it is the preferred route precisely because it
stays inside GitHub's permission model.

#### Allowed hosting routes (in order of preference)

1. **GitHub's own attachment storage** (the `user-attachments` host).
   For private repos this respects the repo's visibility — the upload
   is served only to viewers who can already see the repo. GitHub
   ships no public CLI/REST API for it (the `upload/policies/assets`
   endpoint is web-UI only — a PAT returns 422), but the composer
   accepts a programmatic drop:
   - **Primary — automated (`gh img`).** Generate the image, save to
     `/tmp/<descriptive-name>.png`, then run
     `gh img /tmp/<descriptive-name>.png <issue-or-pr-url>`. It drives
     the user's authenticated browser session (playwright-cli) to open
     the Issue/PR composer, drop the file, wait for GitHub to finish
     uploading, and print the resulting `user-attachments` URL on
     stdout — **without submitting any comment**. Capture that URL and
     slot it into the review body. On macOS it signs itself in
     from a Chromium-based default browser; elsewhere, or when that
     fails, run `gh img --login` once.
     The asset inherits the target repo's
     visibility, so private uploads stay auth-gated.
     Pass the URL of the PR being reviewed, never a URL inferred from
     the checkout. A run that exits 0 but prints no `user-attachments`
     URL is a failure (#444): treat route 1 as unavailable and fall
     through to the skip note below.
     **Availability probe — do NOT use `command -v gh-img` or
     `gh img --help`.** `gh img` is a gh *alias*
     (`img: '!~/.config/gh/bin/gh-img "$@"'`), not a PATH binary and
     not a `gh extension`, so `command -v`/`which`/`gh extension list`
     all miss it; and `gh-img` exits non-zero on `--help`/bad args, so
     a `gh img --help && …` gate false-negatives. Probe with
     `gh alias list | grep -q '^img:'` or
     `[ -x ~/.config/gh/bin/gh-img ]`. Don't fall back to route
     #2 (commit to `assets/`) for a PR/issue-only image just because a
     bad probe said "unavailable" — the cost is binary churn baked into
     the repo's history on merge.
   - **Fallback — manual drag-drop (graceful degradation).** If `gh
     img` can't run (playwright-cli absent, or the browser session is
     logged out / expired), fall back to asking the user to drag
     `/tmp/<descriptive-name>.png` into the GitHub comment box, then
     take the resulting URL and slot it into the review body.
2. **Commit the asset into the repo** under `assets/` (or the
   project's established image directory) and reference it with a
   relative markdown path. Only suitable when the image is meant to
   live with the project. This is the route the **write-blog** skill
   uses for its hero/figure images (committed under Zenn `/images`) —
   write-blog is explicitly OUT of scope for the `gh img` composer-drop
   automation in route #1; its images stay committed in the repo, not
   uploaded to `user-attachments`.
3. **An internally approved storage location** (private Slack
   channel, private Notion, internal object storage) that the user
   has previously sanctioned. Do not invent or assume one.

#### When no allowed route is available — skip the embed

If none of the routes above are usable, **post the review without the
image and without any note about it**. A reader never misses an image that
was not mentioned, while a placeholder such as "image not embedded" only
points at a tooling gap (decided 2026-10-27, after six reviews went out
with that line). The same holds when generation itself was skipped or
failed. Name the skip, and the saved path when an image was generated, to
the user in your reply, never in the posted body: a local path does not
belong on GitHub. Do not block posting on missing hosting, and do not
search for or suggest a public host as a workaround.

### Embedding in the review body

Place the LGTM image **after** the badges, **before** the
"Overall assessment" paragraph, as a block image with descriptive alt
text. The LGTM image is the only own-line image allowed at the top of
an approve review body. The body prose underneath follows the normal
inline-saturation rule for review summary bodies:

```markdown
![verdict](https://img.shields.io/badge/verdict-approve-green) ![depth](https://img.shields.io/badge/depth-standard-yellow) ![findings](https://img.shields.io/badge/findings-0-green)

![LGTM — order number field added](https://github.com/user-attachments/assets/<uuid>)

High design quality; happy to merge. Test symmetry looks good too.
```

### Batch coordination

When a cross-repo-review batch contains multiple `approve` verdicts:

1. After Phase 6 user approval, start the generations in the background
   at once; they run alongside body decoration. On the local backend
   one background job generates the images one after another, because
   the wrapper's lock serializes local generations and N parallel jobs
   would only queue (the later ones time out past a dozen images). On
   Codex, spawn one `image-generator` subagent per `approve` PR in
   parallel (`is_background: true`).
2. In the Phase 6 preview, show "LGTM image generating..." for each
   approve PR with the expected wait: about 2.5 minutes per image on
   the local backend (N × 2.5 minutes in all), about a minute on Codex.
3. As each generation completes (notifications arrive
   asynchronously), upload to the configured host and slot the URL
   into the corresponding review body.
4. When all images are uploaded, re-verify each PR's head
   (`headRefOid`, as `peer-review` does before posting), then finalize
   the bodies and post. A long local wait is exactly when a head moves
   in between.

If any generation fails (backend rejection, network error, the result
check, etc.), fall back to posting that one review without the image.
Don't block the whole batch on a single image.

### Skip conditions (auto-skip without prompting)

- Verdict is `comment` or `request-changes` (LGTM image would be sarcastic
  / wrong tone)
- No usable backend: the local one is not set up or has no cached
  weights, and Codex is logged out or in API-key mode
- Only an external backend is usable and the PR's repo is not in the
  user's own namespace
- The user already declined LGTM images for this session
- PR is in the do-not-decorate list (security / legal / compliance)
- More than 6 `approve` PRs on the local backend (about 15 minutes of
  serialized generation), or more than 20 on Codex: show the expected
  wait and ask once whether to generate all of them

---

## HTML Notation

GitHub's markdown sanitizer accepts a useful subset of HTML. Use it when
plain markdown can't express the intent.

### Allowed and useful tags

| Tag | Use for | Notes |
|-----|---------|-------|
| `<img>` | sized images | `style` is stripped — use integer pixel `height`/`width`. `align="absmiddle"` for mid-sentence vertical centering |
| `<details>` / `<summary>` | collapsible sections | See § Collapsible Sections |
| `<sub>` / `<sup>` | unit suffixes, footnote markers | `H<sub>2</sub>O`, `x<sup>2</sup>` |
| `<kbd>` | keyboard keys | `<kbd>⌘</kbd> + <kbd>K</kbd>` — renders as a key-cap |
| `<br>` | hard line break inside table cells | Plain markdown line breaks don't work inside `\|...\|` |
| `<picture>` / `<source>` | dark/light theme art | Pair with `media="(prefers-color-scheme: dark)"` |

### Sanitizer constraints

- **`style` attribute is stripped** — never rely on inline CSS. Use HTML
  attributes (`height`, `width`, `align`) instead
- **CSS units are ignored** — pixel integers only (`height="24"`, not
  `height="24px"` or `height="1.5em"`)
- **`<script>`, `<iframe>`, event handlers** are stripped entirely
- **`class` and `id` are stripped** in most contexts
- **`align="absmiddle"`** is a legacy attribute but still respected by
  GitHub's renderer for inline image vertical alignment

---

## Collapsible Sections (`<details>`)

Wrap verbose sections in `<details><summary>label</summary>...</details>`
so the default view stays scannable. The user prefers concise GitHub
surfaces; collapsing optional context keeps the top-of-page tight while
preserving the full information.

### When to fold

- Full stack traces, raw command output, large logs
- Long before/after diffs, full benchmark tables
- Secondary rationale, FAQ-style addenda, lengthy migration notes
- Reproduction steps that exceed ~10 lines
- Quoted upstream issue/PR bodies

### When to keep visible

- Headline, decision, and next action
- Badges (always at the top, never inside `<details>`)
- The 1–3 sentences a reader needs to act

### How

```markdown
<details>
<summary>Detailed reproduction steps</summary>

1. ...
2. ...

</details>
```

- Pair `<summary>` with a meaningful label — never just "Details"
- Leave a blank line after `<summary>` and before `</details>` so the
  inner content parses as markdown
- Add `open` (`<details open>`) only when you want the section visible
  by default but still collapsible

### Combine with badges

Badges go above the fold. The collapsible body sits below.

````markdown
![type](https://img.shields.io/badge/type-bug-red) ![severity](https://img.shields.io/badge/severity-major-orange)

Crash on cold start when the cache directory is missing.

<details>
<summary>Stack trace and reproduction logs</summary>

```

... (long output)

```text

</details>
````

---
