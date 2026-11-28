#!/usr/bin/env bash
# Injects runtime secrets and execs the job listener.
# Secret material arrives via ctx.container.start({env}) — NEVER baked.
# credentials.toml must live in a WRITABLE home (a read-only mount fails with
# os error 13), so a file source is copied in rather than mounted.
set -euo pipefail

cred_dir="${HOME:-/home/node}/.local/share/devin"
cred_file="$cred_dir/credentials.toml"

if [[ -n "${DEVIN_CREDENTIALS_TOML:-}" ]]; then
  mkdir -p "$cred_dir"
  (umask 077; printf '%s' "$DEVIN_CREDENTIALS_TOML" > "$cred_file")
elif [[ -n "${DEVIN_CREDENTIALS_FILE:-}" ]]; then
  mkdir -p "$cred_dir"
  cp "$DEVIN_CREDENTIALS_FILE" "$cred_file"
  chmod 600 "$cred_file"
else
  printf 'telstar: no devin credentials (DEVIN_CREDENTIALS_TOML/FILE) — jobs will fail\n' >&2
fi

# gh authenticates from GH_TOKEN alone — no hosts.yml, so the token never
# touches disk. Scrub secret-bearing vars so devin's tool subprocesses can
# never inherit them from the listener's environment.
unset DEVIN_CREDENTIALS_TOML DEVIN_CREDENTIALS_FILE
exec node /opt/telstar/listener.mjs
