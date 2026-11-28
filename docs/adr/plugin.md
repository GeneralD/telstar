# ADR: plugin

- recommended: `grafana/docker-otel-lgtm` bundled-config (confidence: medium)
- runner-up: `open-telemetry/opentelemetry-demo` (mirror-tree convention)

Adopt docker-otel-lgtm's bundled-config layout — every image-bound
artifact under one directory, each file enumerated in an explicit `COPY`
(a de facto manifest), tests adjacent to payload — combined with
otel-demo's convention that a directory's internal shape mirrors its
target filesystem path, so one COPY places the whole tree. For telstar:
`plugin/rootfs/` mirrors container `$HOME` (`rootfs/home/node/.config/devin/…`)
so the Dockerfile needs exactly `COPY plugin/rootfs/ /`. `MANIFEST`
records upstream ref + `source → dest` per file (the sync spec back to
`GeneralD/.config` — our own invention); `tests/manifest.bats` checks
every entry exists and greps for secret patterns — the critical guard
for a public repo.

- reference paths:
  bundled payload + explicit COPY enumeration: `grafana/docker-otel-lgtm/docker/`
  adjacent payload tests: `grafana/docker-otel-lgtm/docker/*.bats`
  target-mirroring config tree: `open-telemetry/opentelemetry-demo/src/flagd/`
- Skip: volume-mount config delivery (we bake at build), starship's
  compile-time module registry, per-dir reference implementations.
