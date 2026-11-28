# ADR: container

- recommended: `grafana/docker-otel-lgtm` (confidence: medium)
- runner-up: `open-telemetry/opentelemetry-demo`

Adopt docker-otel-lgtm's image structure — its whole repo is the artifact
shape telstar needs: a `docker/` dir holding an ARG-version-pinned
multi-stage Dockerfile, an isolated download/install stage, config files
baked at a fixed prefix, `entrypoint.sh` indirection, `HEALTHCHECK`, and
OCI labels. Map to: `node:*-slim AS deps` running `npm i -g devin@<pin>`
→ slim `node:*-slim` final (`USER node`) with `git`/`gh`/`ca-certificates`
installed — a distroless final is impossible because `devin -p` spawns
shell/git. Runner-up otel-demo supplies the clean two-stage Node shape.
Roughly a third of this component is pattern-grafted: no catalog candidate
demonstrates Cloudflare Containers or "listener that spawns a CLI agent",
so those follow CF docs.

- reference paths:
  multi-stage ARG-pinned Dockerfile: `grafana/docker-otel-lgtm/docker/Dockerfile`
  entrypoint indirection: `grafana/docker-otel-lgtm/docker/entrypoint.sh`
  healthcheck: `grafana/docker-otel-lgtm/docker/healthcheck.sh`
  two-stage Node: `open-telemetry/opentelemetry-demo/src/payment/Dockerfile`
- Skip: per-daemon supervision (one process), multi-arch plumbing (npm
  optional deps handle arch), minimal-rootfs/chgrp, cosign/multi-EXPOSE.
