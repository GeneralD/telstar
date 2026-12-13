# plugin — the review-specialized Devin environment

`plugin/rootfs/` mirrors the review container's `$HOME`. The image's
`COPY plugin/rootfs/ /` places the whole tree, so `devin -p` inside the
container runs the owner's own review environment — the same persona
and conventions as the local review setup, curated down to what a
review needs.

## Layout

```text
rootfs/home/node/
├── .config/
│   ├── devin/
│   │   ├── config.json        # authored: swe-2-1-medium default, permission
│   │   │                      # policy, deny/progress hooks, no machine wiring
│   │   ├── AGENTS.md          # authored: review-only global rules
│   │   ├── rules/             # ported: gated rules subset
│   │   ├── skills/
│   │   │   ├── peer-review/SKILL.md           # the engine (ported)
│   │   │   └── cross-repo-review/depths/      # ported depth checklists
│   │   ├── agents/pr-reviewer.md              # ported, model pin stripped
│   │   └── hooks/
│   │       ├── deny-guard.sh                  # ported, +x, needs jq
│   │       └── progress.sh                    # authored, +x, tool-activity marker
│   ├── telstar/
│   │   └── review-prompt.md   # authored: devin -p prompt template
│   └── gh/
│       ├── config.yml         # authored: `reaction` alias only
│       └── bin/gh-reaction    # ported, +x — the reaction wrapper
└── .devin/
    └── rules -> ../.config/devin/rules   # symlink; Devin reads
                                          # ~/.devin/rules, the ported
                                          # files reference ~/.config —
                                          # both resolve, same as upstream
```

`MANIFEST` enumerates every payload file as `source -> dest`; a
`source` of `authored` means the file is maintained in this repo and
`sync.sh` skips it. `plugin/sync.sh [config-root]` re-copies each
ported entry from a dotfiles checkout and applies the scrub in the
MANIFEST header, so a re-sync cannot re-import machine-local content.
`tests/manifest.bats` is the public-repo guard: every dest exists, no
secret patterns, no machine-local references.

## Requirements on the container image

- `jq` must be installed — `peer-review` Phase 5 validates the review
  payload with it, and `deny-guard` refuses every `exec` call without
  it (fail-closed by design). Missing `jq` surfaces at the first exec.
- `git`, `gh`, `bash`, `awk`, `sed`, `grep` — `gh` authenticates via
  `GH_TOKEN`/`GH_HOST` env at run time; no `hosts.yml` is baked in.

## Decisions

### LGTM images: kept enabled

The ported `peer-review` + `github-markdown` files carry the full LGTM
flow; it was **not** waived for this env. The local patrol skipped image
generation because ~2.5 min of local-backend latency sits on the user's
critical path — a cloud review is asynchronous, so the latency is free.

In the stock image the flow degrades exactly as documented: no
generation backend (`make-image` is not ported — mflux is a macOS-local
backend, Codex OAuth is not provisioned) and no upload route (`gh img`
needs a real browser session), so an `approve` review posts without an
image and notes nothing. To light it up later, provision a backend
reachable from the container plus an allowed host — no env changes are
needed; the rules and skill already describe the flow.

Note: the v1 relay posts `COMMENT` reviews only (GOALS), so the
approve-only LGTM path does not fire until `APPROVE` verdicts are
enabled — the capability is in place for when they are.

### mojiemoji prestamp: dropped

The `prestamp` machinery is **not** ported. It is a Python package
(`mojiemoji-core`, ~20 modules + YAML catalogs) whose entry point needs
`python3` + PyYAML; the image's `node:24-bookworm-slim` base ships
neither, and vendoring an interpreter plus a plugin checkout buys
decorative stamps only. `peer-review`'s decoration gate is conditional —
"if an installed decoration skill covers the language" — so its absence
no-ops cleanly rather than failing.

Re-enable path if stamps are wanted (tracked as the "stamp flourish"
bold addition): the image installs `python3` + `python3-yaml`, this
plugin vendors `mojiemoji-core` + `prestamp.py` under
`~/.local/share/mojiemoji/` via new MANIFEST entries, and a `mojiemoji`
skill dir makes the decoration gate find it.

### deny-guard: kept, and why

The container is disposable, but the GitHub token inside it is real.
`deny-guard` hard-blocks the irreversible commands — `git push --force`,
`rm -rf`, `sudo`, device writes — regardless of the permission mode
`devin -p` is invoked with. `git push` itself is a config `deny` so a
review can never write history.

### progress hook: authored, and why

`devin -p` hides tool execution from its stdout, so stdout silence is not
a liveness signal. `progress.sh` runs before and after every tool, drains
the hook payload without recording it, and touches only
`$TELSTAR_PROGRESS_FILE`, which the listener passes to the devin process.
The listener reads that file's mtime as tool activity; no command text or
tool output crosses into the progress file.
