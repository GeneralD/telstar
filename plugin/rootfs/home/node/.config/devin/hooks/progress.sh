#!/usr/bin/env bash
# progress — mark devin tool activity for the telstar listener.
# Hook stdin can carry a large tool payload, so drain it before touching the file.
set -euo pipefail

cat >/dev/null 2>/dev/null || true
file="${TELSTAR_PROGRESS_FILE:-}"
[ -n "$file" ] || exit 0
mkdir -p "$(dirname "$file")" 2>/dev/null || exit 0
touch "$file" 2>/dev/null || true
exit 0
