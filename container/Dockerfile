# syntax=docker/dockerfile:1
# Exemplar: grafana/docker-otel-lgtm/docker/Dockerfile (ARG-pinned multi-stage).
ARG NODE_IMAGE=node:24-bookworm-slim

# --- devin install stage: keeps npm cache out of the final image ---
FROM ${NODE_IMAGE} AS devin
ARG DEVIN_VERSION=3000.15.14
RUN npm install --global "devin@${DEVIN_VERSION}" && npm cache clean --force

FROM ${NODE_IMAGE}
ARG GH_VERSION=2.106.0
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      ca-certificates curl git jq openssh-client \
    && rm -rf /var/lib/apt/lists/*
RUN arch="$(dpkg --print-architecture)" \
    && curl -sSfL "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_${arch}.tar.gz" \
      | tar -xz -C /usr/local/bin --strip-components=2 "gh_${GH_VERSION}_linux_${arch}/bin/gh" \
    && gh --version
# gh repo clone scopes its credential helper to the clone itself; every later
# git call (pull/N/head fetch, devin's own git) needs it system-wide. The
# helper reads GH_TOKEN per call, so no secret lands in this layer.
RUN git config --system credential.https://github.com.helper '!gh auth git-credential'
COPY --from=devin /usr/local/lib/node_modules /usr/local/lib/node_modules
# npm's /usr/local/bin/devin is a symlink to bin/devin.js inside the package;
# COPY --from dereferences it and the launcher then can't resolve its sibling
# platform package. Recreate the link instead of copying it.
RUN ln -s /usr/local/lib/node_modules/devin/bin/devin.js /usr/local/bin/devin
# Review-specialized devin env: plugin/rootfs mirrors container $HOME root (/).
COPY plugin/rootfs/ /
# The shared review-policy catalog — same file the Worker bundles, so both
# gates enforce one model list (see worker/src/routes/review.schema.ts).
COPY shared/telstar.json /home/node/.config/telstar/telstar.json
COPY container/entrypoint.sh /entrypoint.sh
COPY container/src/ /opt/telstar/
RUN chmod +x /entrypoint.sh && chown -R node:node /home/node
USER node
# Free-model floor: the job body and the Worker's DEVIN_MODEL secret both
# override this, but when neither says anything the image itself pins a free
# swe-2-1 — devin's own CLI default is Cognition's to change and most tiers
# are billed (swe-2, adaptive), so omitting --model was a silent cost leak.
ENV DEVIN_MODEL=swe-2-1
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/entrypoint.sh"]
