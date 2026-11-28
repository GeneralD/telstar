---
description: "Review conduct on other people's work — personal rules are taste and must be phrased as suggestions, never cited as team standards; only project-shared conventions may be cited. Load when writing PR review comments, review replies, issue comments, or cross-repo reviews aimed at others."
trigger: model_decision
---

# PR Review Conduct — Don't Cite Personal Rules as Team Standards

When reviewing other people's pull requests (or any GitHub surface where the
audience is teammates rather than yourself), **never cite the user-global
rules under `~/.devin/rules/` as if they were a shared team
standard.** Those files encode the user's personal coding philosophy, and
the PR author has never agreed to them — citing them as "規約"
("convention") or "レビュー規約" ("review standard") makes the reviewee
feel ambushed by a rule they never saw.

## Files this applies to

`~/.config/devin/AGENTS.md` and everything under `~/.devin/rules/` is
personal:

- `code-philosophy.md` (functional, no `let`, declarative iteration,
  past-participle naming, guard-clause-only `if`)
- `dart-conventions.md` (fvm toolchain, sealed `Result`, `dart:io` test
  behaviors, custom_lint boundaries)
- `rust-conventions.md` (`Result` + `?` in tests, iterator chains,
  `let else`, no `unwrap()`)
- `swift-conventions.md` (extension-based protocol conformance, computed
  vs function, clock injection)
- `development-practices.md` (400-line file limit, mock strategy)
- All other files in this directory

The user's preferences in CLAUDE.md (response style, language, etc.) are
also personal — same rule applies.

## What counts as team-shared (citing OK)

Only references the PR author can plausibly look up and verify:

- The repo's own `CLAUDE.md`, `CONTRIBUTING.md`, `.devin/rules/`,
  `.gitar/rules/`, `.coderabbit.yml`, README, ADRs in `docs/`
- Standard-library docs, language style guides (Rust API Guidelines,
  Swift API Design Guidelines, PEP 8, etc.) — but only when they
  genuinely back the point
- Lint/format tool rules that the project actually has configured
  (clippy with the relevant lint enabled, rustfmt, ESLint config, etc.)
- A commit, PR, or issue in the same repo that established the
  convention

When unsure, ask: "would the PR author find this rule on their own?"
If no, it's personal — frame it as a suggestion, not a standard.

## How to phrase suggestions instead

Frame personal preferences as **observations or proposals**, not violations:

```text
✗ Don't write:
  - "レビュー規約に違反しています"
  - "コーディング規約では `if` はガード節専用です"
  - "規約上 `unwrap()` は禁止"
  - "規約により iterator chain を推奨"

✓ Write instead:
  - "個人的には ~ の方が読みやすいと思いました"
  - "提案です: `Iterator::find` で書くと宣言的になります"
  - "ここは `?` で伝播させた方が、テスト失敗時のメッセージが具体的になりそうです"
  - "好みの範囲ですが、`build_*` より過去分詞の方が副作用なしと伝わるかな〜と"
```

Severity also matters: a personal-taste suggestion should be `nitpick`
or `suggestion`, never `warning` or `critical`.

## Where this applies

All GitHub surfaces where the reader is someone else:

- PR review comments (inline + body)
- PR review thread replies
- Cross-repo review (the `cross-repo-review` skill, the `pr-reviewer`
  subagent — its prompt should not include the personal rules as
  "Reviewer's coding standards" verbatim either)
- Issue comments and replies
- Release notes
- Slack/Notion messages aimed at colleagues

When you spawn a `pr-reviewer` (or any review-style) subagent, do **not**
paste the contents of `~/.devin/rules/` files into the prompt
under a heading like "Reviewer's coding standards". Either omit them or
pass them as personal taste with explicit framing — the subagent will
otherwise quote them as "規約" in published comments.

## What still applies normally

- **Your own code**: the personal rules govern your own writing
  (in private repos, scratchpads, drafts) and any code you author in
  shared repos. They just don't get cited as the *reason* in reviews.
- **Self-talk in this conversation**: when reasoning out loud or
  drafting, you may name the rule freely.
- **Project-defined rules**: cite repo-local conventions liberally —
  they're shared.

## Why

The user is one engineer on a team with their own standards. Importing
personal preferences into a review under the banner of "規約" creates
authority where none exists, frustrates colleagues, and erodes the
review's credibility. Frame personal taste honestly as taste, and team
standards honestly as team standards.
