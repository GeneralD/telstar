#!/usr/bin/env bash
# deny-guard — hard-block a short list of destructive commands.
#
# Fires on PreToolUse(exec). permission_mode=smart lets a fast model
# auto-run actions it judges safe — but a judgment can be wrong, so this
# hook is the deterministic floor beneath it: it refuses the irreversible
# calls outright, and it fails CLOSED — a call it cannot inspect (missing
# jq, malformed payload) blocks rather than silently permits. Keep the
# list SHORT — anything recoverable belongs to the normal permission flow.
#
# Blocked at a COMMAND POSITION (start of text, or after ; && || | ( ) { }
#  outside quotes — a separator inside quotes is data, except $( and `
#  inside "…" which still execute and count as boundaries):
#   rm carrying BOTH recursive and force flags — rm -rf, -fr, -r -f,
#     --recursive --force, and mixed long/short forms like --recursive -f
#   sudo / doas / pkexec                      — privilege escalation
#   git push --force | -f | -fu …             — rewrites remote history
#     (--force-with-lease stays allowed); git global options
#     (-C dir, -c k=v, …) do not hide the subcommand
#   git reset --hard                          — discards uncommitted work
#   dd … of=/dev/…                            — raw device overwrite
#   mkfs | mkfs.ext4 | mke2fs | mkdosfs | mkntfs |
#     shutdown | reboot | halt | poweroff
#
# Command-position machinery is shared with op-write-guard.sh: heredoc
# bodies are data (a doc being written may quote `rm -rf`) unless the
# heredoc feeds a shell, shell keywords (then/do/if/…) and wrappers
# (env/sudo/command/exec/nice/nohup/time/!) are skipped to reach the
# command name, and a quoted body handed to a shell — sh -c '…',
# bash -c "…", eval '…' — is itself a command stream (checked one level
# deep).
# Accepted gaps, same spirit as op-write-guard: rm reached through xargs
# or find -exec is not at a command position; $( inside "…" drops the
# outer-quote context for the rest of the line, so prose AFTER a command
# substitution can over-block; nesting deeper than one level of quoting is
# not followed. A heuristic guardrail, not a sandbox.
#
# No "ask" exists for PreToolUse and this hook keeps no state, so the
# block is permanent from the agent's side: the reason text tells the
# USER to run the command themselves, outside the agent.

set -euo pipefail

input=$(cat)

# This hook IS the guardrail, so everything that leaves the command
# uninspectable emits a block rather than exiting silently.
block() { # $1 = reason
  jq -n --arg reason "$1" '{decision: "block", reason: $reason}' 2>/dev/null \
    || printf '{"decision":"block","reason":"%s"}\n' "$1"
  exit 0
}

command -v jq >/dev/null 2>&1 \
  || block 'deny-guard cannot run: jq is not installed. An exec call this hook cannot inspect is refused — install jq, or run the command yourself.'

cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty' 2>/dev/null) \
  || block 'deny-guard got an unparseable hook payload; refusing rather than permitting blind — run the command yourself.'
[ -z "$cmd" ] && exit 0

# Same preprocessing as op-write-guard.sh — fold line continuations, drop
# heredoc BODIES unless the heredoc feeds a shell.
cmd=$(printf '%s\n' "$cmd" | sed -e ':a' -e '/\\$/{N;s/\\\n/ /;ba' -e '}')
stripped=$(printf '%s\n' "$cmd" | awk '
  skip != "" { if ($0 == skip) skip = ""; next }
  match($0, /<<-?[[:space:]]*["'"'"']?[A-Za-z_][A-Za-z0-9_]*/) {
    tag = substr($0, RSTART, RLENGTH); sub(/^<<-?[[:space:]]*["'"'"']?/, "", tag)
    head = substr($0, 1, RSTART - 1)
    if (head !~ /(^|[[:space:]\/])(ba|z)?sh([[:space:]]|$)|(^|[[:space:]])eval([[:space:]]|$)/) skip = tag
  }
  { print }')

# Quote-aware split so one command lands per line and ^ anchors every
# candidate at a command position. A separator inside '…' or "…" is data —
# but inside "…", $( and ` still execute, so they DO split (and we drop
# the outer-quote context rather than miss the substitution).
split_commands() {
  awk '
    BEGIN { q = sprintf("%c", 39) }
    {
      for (i = 1; i <= length($0); i++) {
        c = substr($0, i, 1)
        if (sq) {
          printf "%s", c
          if (c == q) sq = 0
          continue
        }
        if (dq) {
          if (substr($0, i, 2) == "$(") { printf "\n"; i++; dq = 0; continue }
          if (c == "`") { printf "\n"; dq = 0; continue }
          printf "%s", c
          if (c == "\\") { i++; printf "%s", substr($0, i, 1); continue }
          if (c == "\"") dq = 0
          continue
        }
        if (c == q) { sq = 1; printf "%s", c; continue }
        if (c == "\"") { dq = 1; printf "%s", c; continue }
        if (c == "\\") { printf "%s", c; i++; printf "%s", substr($0, i, 1); continue }
        two = substr($0, i, 2)
        if (two == "&&" || two == "||" || two == "$(") { printf "\n"; i++; continue }
        if (index(";&|()`{}", c)) printf "\n"; else printf "%s", c
      }
      printf "\n"
    }'
}
segments=$(printf '%s\n' "$stripped" | split_commands)

# Leading no-op wrappers, shell keywords, and negation a command can hide
# behind (if X; then rm … / while X; do rm … / time rm … / ! rm …).
# `sudo` is deliberately IN this prefix (sudo rm -rf must still block) and
# checked separately below, where the skip-prefix excludes it so `sudo`
# itself is caught.
prefix='^[[:space:]]*(([[:alnum:]_]+=[^[:space:]]*|env|-u[[:space:]]+[[:alnum:]_]+|-i|sudo|command|exec|nice|nohup|eval|time|then|do|else|elif|if|while|until|for|select|!)[[:space:]]+)*'
prefix_nosudo='^[[:space:]]*(([[:alnum:]_]+=[^[:space:]]*|env|-u[[:space:]]+[[:alnum:]_]+|-i|command|exec|nice|nohup|eval|time|then|do|else|elif|if|while|until|for|select|!)[[:space:]]+)*'

# git global options (-C dir, -c k=v, --git-dir=…, -p, …) sit between the
# binary and the subcommand; each option may take one (possibly quoted)
# value, e.g. git -C "$repo" push --force.
gopts='([[:space:]]+-[^[:space:]]+([[:space:]]+("[^"]*"|'"'"'[^'"'"']*'"'"'|[^-[:space:]][^[:space:]]*))?)*'

# check_segments <newline-separated commands> — sets $what on the first
# blocked class found, returns 1 when the list is clean.
check_segments() {
  local segs=$1 rmsegs
  # rm carrying BOTH a recursive flag (short cluster containing r/R or
  # --recursive) and a force flag (short cluster containing f or --force),
  # in any order or option mix. Flag checks are token-anchored so a long
  # option's inner letters (--force has an r) cannot satisfy the other side.
  rmsegs=$(printf '%s\n' "$segs" | grep -E "${prefix}[\"']?([^[:space:]]*/)?rm[\"']?[[:space:]]" || true)
  if [ -n "$rmsegs" ] \
    && printf '%s\n' "$rmsegs" | grep -Eq '([[:space:]]|^)-[[:alnum:]]*[rR][[:alnum:]]*|--recursive([[:space:]]|$)' \
    && printf '%s\n' "$rmsegs" | grep -Eq '([[:space:]]|^)-[[:alnum:]]*[fF][[:alnum:]]*|--force([[:space:]]|$)'; then
    # shellcheck disable=SC2016  # backticks are markdown in the reason text
    what='`rm` with recursive+force flags'
  elif printf '%s\n' "$segs" | grep -Eq "${prefix_nosudo}[\"']?([^[:space:]]*/)?(sudo|doas|pkexec)[\"']?([[:space:]]|$)"; then
    # shellcheck disable=SC2016
    what='`sudo`/`doas`/`pkexec`'
  elif printf '%s\n' "$segs" | grep -Eq "${prefix}[\"']?([^[:space:]]*/)?git[\"']?${gopts}[[:space:]]+push([[:space:]]+-[^[:space:]]+)*[[:space:]]*(--force|-[[:alnum:]]*f[[:alnum:]]*)([[:space:]]|$)"; then
    # shellcheck disable=SC2016
    what='`git push --force`/`-f` (use `--force-with-lease`, or have the user push)'
  elif printf '%s\n' "$segs" | grep -Eq "${prefix}[\"']?([^[:space:]]*/)?git[\"']?${gopts}[[:space:]]+reset([[:space:]]+-[^[:space:]]+)*[[:space:]]*--hard([[:space:]]|$)"; then
    # shellcheck disable=SC2016
    what='`git reset --hard`'
  elif printf '%s\n' "$segs" | grep -Eq "${prefix}[\"']?([^[:space:]]*/)?dd[\"']?[[:space:]].*of=/dev/"; then
    # shellcheck disable=SC2016
    what='`dd` writing to a device'
  elif printf '%s\n' "$segs" | grep -Eq "${prefix}[\"']?([^[:space:]]*/)?(mkfs[a-zA-Z0-9._]*|mke2fs|mkdosfs|mkntfs|shutdown|reboot|halt|poweroff)[\"']?([[:space:]]|$)"; then
    # shellcheck disable=SC2016
    what='`mkfs`/`shutdown`/`reboot`/`halt`/`poweroff`'
  else
    return 1
  fi
}

if ! check_segments "$segments"; then
  # A quoted body handed to a shell (-c) or eval is itself a command
  # stream — extract it and run the same battery one level deep.
  inner=$(printf '%s\n' "$segments" | awk '
    /(^|[[:space:]\/])(ba|z|da)?sh([[:space:]]+-[^[:space:]]+)*[[:space:]]+-[^[:space:]]*c([[:space:]]|$)|(^|[[:space:]])eval([[:space:]]|$)/ {
      line = $0
      while (match(line, /"[^"]*"|'"'"'[^'"'"']*'"'"'/)) {
        print substr(line, RSTART + 1, RLENGTH - 2)
        line = substr(line, RSTART + RLENGTH)
      }
    }')
  if [ -n "$inner" ]; then
    check_segments "$(printf '%s\n' "$inner" | split_commands)" || exit 0
  else
    exit 0
  fi
fi

block "This command is on the destructive deny list (${what}) — the agent never runs it. Surface this to the user so they can run it themselves in a terminal."
