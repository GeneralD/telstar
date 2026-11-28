---
description: "Changing an invariant means grepping for every statement of it and fixing all copies in one commit."
trigger: glob
globs:
  - "**/AGENTS.md"
  - "**/CLAUDE.md"
  - "**/GEMINI.md"
  - "**/docs/**/*.md"
  - "**/devin/rules/*.md"
  - "**/devin/hooks/injected-rules/*.md"
  - "**/.claude/rules/*.md"
  - "**/skills/**/SKILL.md"
---

# Documented Invariants Live in More Than One Place

A rule, contract, count, or setup promise is almost never stated once.
The same invariant gets restated in rule files, `AGENTS.md` /
`CLAUDE.md`, per-OS setup guides, bootstrap skills, and task comments —
each written at a different time, none of them cross-referenced.

**When you change an invariant, grep for every place that describes it
and update them in the same commit.** This rule attaches on both
sides — the prose that states an invariant and the config that implements
it — because the stale sentence is usually in the file the change never
opened. Changing the behavior and leaving
the prose is worse than not changing it at all: the stale text keeps
promising the old guarantee, and reviewers and review bots re-cite it as
a violation of the new behavior.

- **Search by the words, not by the file you touched.** Grep the claim's
  distinctive vocabulary — `locked`, `lockfile`, "5 contracts", the old
  option name — across the repo, not just the directory you were in.
- **An ADR or changelog entry is not a substitute.** Recording *why* the
  invariant changed does not stop the old statement from reading as
  current to anyone who lands on it.
- **Counts and enumerations are the most fragile form.** "the five
  contracts", "both filters", "each of the three passes" go stale on the
  next addition. Prefer naming the mechanism over the tally.
- **Setup guides are the canonical procedure; bootstrap skills in shim
  form hold only orchestration.** A step change edits `docs/setup-*.md`
  alone for every harness that executes the guides at run time. A skill
  still embedding its own copy of the steps keeps manual both-edit sync
  until it converts. An orchestration change (skip checks, gap protocol,
  asking conventions) edits each harness's shim, or one harness runs the
  old contract.

## Why

The failure is invisible from the change itself: the code is correct, the
tests pass, and the stale sentence sits in a file the diff never opened.
It surfaces later as a reviewer citing the old invariant, or a fresh
machine provisioned against a promise the tooling no longer keeps.
