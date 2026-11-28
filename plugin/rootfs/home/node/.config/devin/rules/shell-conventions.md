---
description: "Shell scripting discipline: fail loudly, quote everything, shellcheck-clean; match advice to the shebang."
trigger: glob
globs:
  - "**/*.sh"
  - "**/*.bash"
  - "**/*.zsh"
  - "**/.zshrc"
  - "**/.bashrc"
---

# Shell Conventions

Shell-scripting discipline for this repo. Follow the script's shebang: some `*.sh` files may be POSIX `sh` (no `pipefail` / `[[ ]]`), while bash/zsh scripts can use the stricter features below.
These are robustness conventions — fail loudly, quote everything, and
stay `shellcheck`-clean.

> **Match advice to the shebang.** `*.sh` can be a POSIX `#!/bin/sh`
> script, which supports neither `-o pipefail` nor `[[ ]]`. The bash/zsh
> features below assume a bash or zsh shebang — under `#!/bin/sh` use
> `set -eu`, plain `[ ]`, and POSIX constructs only.

## Fail fast with `set -euo pipefail`

**For bash/zsh scripts, start with strict mode (`set -euo pipefail`).** Avoid enabling it in interactive rc files
(`.zshrc`/`.bashrc`) where `-e` can make the shell unusable. Without strict mode a failed command is ignored,
an unset variable expands to empty, and a failure in the middle of a pipe is masked by the last command's success.

```bash
#!/usr/bin/env bash
set -euo pipefail
```

- `-e` exit on any unhandled non-zero
- `-u` error on unset variables (catches typos)
- `-o pipefail` a pipeline fails if any stage fails, not just the last

When a command is *expected* to fail, handle it explicitly
(`cmd || true`, or `if ! cmd; then …`).

## Guard before destructive operations — abort, don't warn-and-continue

**A check that detects a problem but lets execution continue is not a guard.**
Before any mutation, deletion, or overwrite, verify the precondition and **hard
early-exit** on failure (`return 1` / `exit 1` / refuse) — placed *before* the
mutation, never a `warn(); continue` that falls through into the writes. The
failure mode is always the same: the check fires, logs a warning or returns a
soft signal, then proceeds to mutate the exact state the guard meant to
protect. The damage is often unrecoverable (deleted refs, clobbered files).

- **Re-read live state for possibly-stale preconditions.** For a destructive op
  against state that may have moved, re-check the *live* state right before
  acting and abort on mismatch — don't trust an earlier classification or a
  cached value. E.g. before `git push --delete <branch>`, re-verify the live
  remote tip (`git ls-remote origin refs/heads/<branch>`) against the SHA you classified, and refuse if it
  moved — a stale ref would destroy live commits the restore SHA can't recover.
- **Never let a skipped/blocked prerequisite reach a success report.** A failed
  `git apply`, a lock held by another process (`lsof`), or a missing input must
  abort the pipeline and report failure — not fall through and claim success.

## Quote every expansion

**Always double-quote variable and command substitutions** —
`"$var"`, `"$(cmd)"`, `"${arr[@]}"`. Unquoted expansions undergo word
splitting and glob expansion, which breaks on spaces, tabs, and `*`.

```bash
# Good
rm -- "$file"
for f in "${files[@]}"; do process "$f"; done

# Bad — splits on whitespace, globs unexpectedly
rm $file
for f in $files; do process $f; done
```

## Modern test and substitution syntax

- **`[[ ]]` over `[ ]`** in bash/zsh — no word-splitting inside, supports
  `&&` / `||` / `=~`, fewer quoting traps
- **`$(…)` over backticks** — nestable and readable
- **`$(( ))` for arithmetic**, not `expr`

```bash
# Good
if [[ -f "$path" && "$name" == prefix_* ]]; then ...
count=$(( count + 1 ))

# Avoid
if [ -f $path -a "$name" = "prefix_*" ]; then ...
count=`expr $count + 1`
```

## Scope variables with `local`

**Declare function variables `local`** so they don't leak into the global
namespace and clobber the caller. Separate declaration from command
substitution to keep the assignment's exit status visible (a combined
`local x=$(cmd)` masks `cmd`'s failure).

```bash
# Good
parse_id() {
  local raw
  raw=$(read_field "$1") || return 1
  printf '%s\n' "${raw##*/}"
}
```

## `printf` over `echo` for data

**Use `printf` to emit data.** `echo`'s handling of `-n`, `-e`, and
leading `-` differs across shells and platforms; `printf` is portable and
predictable.

```bash
# Good
printf '%s\n' "$value"

# Fragile — flag handling varies, mangles values starting with -
echo "$value"
```

## Stay shellcheck-clean

Run `shellcheck` on every script and resolve (don't blanket-disable) its
findings — it catches the quoting, `set -e` pitfalls, and subshell-scope
bugs above before they ship. Suppress an individual line only with a
justified `# shellcheck disable=SCxxxx` comment.
