#!/usr/bin/env bash
# Re-copies every MANIFEST entry from a dotfiles checkout into
# plugin/rootfs/, applying the public-repo scrub described in the MANIFEST
# header so a re-sync never re-imports machine-local content.
#
# Usage: plugin/sync.sh [path-to-config-root]
#        (default: ${XDG_CONFIG_HOME:-~/.config})
set -euo pipefail

plugin_dir="$(cd "$(dirname "$0")" && pwd)"
manifest="$plugin_dir/MANIFEST"
src_root="${1:-${XDG_CONFIG_HOME:-$HOME/.config}}"

trim() { # strip surrounding whitespace
  local s=$1
  s="${s%"${s##*[![:space:]]}"}"; s="${s#"${s%%[![:space:]]*}"}"
  printf '%s' "$s"
}

# scrub <dest-file> — the public-repo transform. `"$HOME/x"` (quoted) is
# rewritten as `~/x` — a tilde inside quotes never expands, so the quotes
# must go with the variable. Under agents/, any `model:` pin is dropped:
# a ported profile follows the env's config.json pin, never a foreign one.
scrub() {
  local f=$1 tmp
  case "$f" in
    *.md) ;;
    *) return 0 ;;
  esac
  tmp=$(mktemp)
  if [ "${f##*/agents/}" != "$f" ]; then
    # shellcheck disable=SC2016  # `$HOME` is the literal being scrubbed,
    # not an expansion — single quotes are correct here.
    sed -e 's|"\$HOME/\([^"]*\)"|~/\1|g' -e 's|\$HOME|~|g' \
        -e '/^model:[[:space:]]/d' "$f" >"$tmp"
  else
    # shellcheck disable=SC2016  # same literal `$HOME` scrub as above.
    sed -e 's|"\$HOME/\([^"]*\)"|~/\1|g' -e 's|\$HOME|~|g' "$f" >"$tmp"
  fi
  cat "$tmp" >"$f"; rm -f "$tmp"
}

copied=0 skipped=0
while IFS= read -r line; do
  case "$line" in
    \#*|"") continue ;;
    *"->"*) ;;
    *) continue ;;
  esac
  src=$(trim "${line%%->*}")
  dest=$(trim "${line##*->}")
  if [ "$src" = authored ]; then
    printf 'authored (kept in repo): %s\n' "$dest"
    skipped=$((skipped + 1))
    continue
  fi
  if [ ! -f "$src_root/$src" ]; then
    printf 'MISSING SOURCE: %s\n' "$src_root/$src" >&2
    exit 1
  fi
  dest_path="$plugin_dir/rootfs/$dest"
  mkdir -p "$(dirname "$dest_path")"
  cp -p "$src_root/$src" "$dest_path"
  scrub "$dest_path"
  printf '%s -> %s\n' "$src_root/$src" "$dest"
  copied=$((copied + 1))
done < "$manifest"

printf 'synced %d file(s), %d authored\n' "$copied" "$skipped"
