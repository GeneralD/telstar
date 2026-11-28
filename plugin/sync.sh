#!/usr/bin/env bash
# Re-copies every MANIFEST entry from a GeneralD/.config checkout into
# plugin/rootfs/. Usage: plugin/sync.sh [path-to-dotfiles-checkout]
set -euo pipefail

manifest="$(cd "$(dirname "$0")" && pwd)/MANIFEST"
src_root="${1:-${XDG_CONFIG_HOME:-$HOME/.config}}"

grep -v '^#' "$manifest" | grep '->' | while IFS= read -r line; do
  src="${line%%->*}"; dest="${line##*->}"
  src="${src%"${src##*[![:space:]]}"}"; src="${src#"${src%%[![:space:]]*}"}"
  dest="${dest%"${dest##*[![:space:]]}"}"; dest="${dest#"${dest%%[![:space:]]*}"}"
  printf '%s -> %s\n' "$src_root/$src" "$dest"
done
