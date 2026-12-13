#!/usr/bin/env bats
# plugin/tests/manifest.bats — the public-repo guard. Every MANIFEST dest
# must exist under plugin/rootfs/ and no file may carry secret material.

setup() {
  plugin_dir="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
}

@test "every MANIFEST dest exists under plugin/rootfs" {
  missing=0
  while IFS= read -r line; do
    case "$line" in
      \#*|"") continue ;;
      *"->"*) ;;
      *) continue ;;
    esac
    dest="${line##*->}"
    dest="$(echo "$dest" | sed 's/^ *//;s/ *$//')"
    if [ ! -e "$plugin_dir/rootfs/$dest" ]; then
      echo "missing dest: $dest"
      missing=1
    fi
  done < "$plugin_dir/MANIFEST"
  [ "$missing" -eq 0 ]
}

@test "no secret-shaped content inside plugin/rootfs" {
  ! grep -rEl 'windsurf_api_key = "|ghp_[A-Za-z0-9]{20,}|github_pat_|op://[^" ]+' \
    "$plugin_dir/rootfs/" 2>/dev/null
}

@test "no machine-local references inside plugin/rootfs" {
  # The payload is ported from a real machine — literal $HOME, absolute
  # /Users/ paths, plist paths, and jam/mcpm wiring must not cross into
  # the image. `~/` (tilde) is portable and allowed.
  ! grep -rEl '\$HOME|/Users/|\.plist|mcpm|launchd|Library/' \
    "$plugin_dir/rootfs/" 2>/dev/null
  ! grep -rwEl 'jam' "$plugin_dir/rootfs/" 2>/dev/null
}

@test "devin config wires the progress hook before and after every tool" {
  config="$plugin_dir/rootfs/home/node/.config/devin/config.json"
  pre=$(jq '[.hooks.PreToolUse[]? | select((.matcher // "") == "") | .hooks[]? | select(.command == "~/.config/devin/hooks/progress.sh")] | length' "$config")
  post=$(jq '[.hooks.PostToolUse[]? | select((.matcher // "") == "") | .hooks[]? | select(.command == "~/.config/devin/hooks/progress.sh")] | length' "$config")
  [ "$pre" -eq 1 ]
  [ "$post" -eq 1 ]
}

@test "progress hook touches an empty marker and never fails closed" {
  hook="$plugin_dir/rootfs/home/node/.config/devin/hooks/progress.sh"
  tmp="$(mktemp -d)"
  printf '{"tool_input":{"secret":"payload-only"}}\n' |
    env TELSTAR_PROGRESS_FILE="$tmp/nested/progress" "$hook"
  [ -f "$tmp/nested/progress" ]
  [ ! -s "$tmp/nested/progress" ]
  printf '{}\n' | env -u TELSTAR_PROGRESS_FILE "$hook"
  printf '{}\n' | env TELSTAR_PROGRESS_FILE="/dev/null/impossible" "$hook"
}
