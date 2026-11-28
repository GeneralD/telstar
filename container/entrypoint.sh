#!/usr/bin/env bash
# Injects runtime secrets and execs the job listener.
# Secret material arrives via ctx.container.start({env}) — NEVER baked.
set -euo pipefail

home="${HOME:-/home/node}"
cred_dir="$home/.local/share/devin"

if [[ -n "${DEVIN_CREDENTIALS_TOML:-}" ]]; then
  mkdir -p "$cred_dir"
  umask 077
  printf '%s' "$DEVIN_CREDENTIALS_TOML" > "$cred_dir/credentials.toml"
fi

if [[ -n "${GH_TOKEN:-}" ]]; then
  mkdir -p "$home/.config/gh"
  umask 077
  printf 'hosts:\n  github.com:\n    oauth_token: %s\n' "$GH_TOKEN" > "$home/.config/gh/hosts.yml"
fi

exec node /opt/telstar/listener.mjs
