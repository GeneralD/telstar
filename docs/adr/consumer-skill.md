# ADR: consumer-skill

- recommended: `serverless/examples` (confidence: medium)
- runner-up: `alan2207/bulletproof-react` (docs per-topic organization)

Adopt serverless/examples' "self-contained directory + per-directory
README" convention: each example dir is fully copy-pasteable, matching
how consumers drop the template into their own repo. Per-example README
formula — H1 → one-line description → use cases → numbered steps →
expected-output block — is a proven 5-minute quickstart, and the
expected-output block doubles as the troubleshooting anchor ("you should
see a review comment within N min"). `examples/consumer-repo/` mirrors
the TARGET repo layout (`.github/workflows/telstar-review.yml` inside)
so "copy this subtree to your repo root" is literally true. Include a
blunt Limits section: public repos ride free; private repos consume
Actions minutes (accepted Copilot-parity caveat).

- reference paths:
  self-contained example + README formula: `serverless/examples/aws-node-simple-http-endpoint/`
  root catalog README: `serverless/examples/README.md`
  docs per-topic fallback: `alan2207/bulletproof-react/docs/`
- Skip: auto-generated TOC/table scripts, README front-matter metadata,
  multi-platform template matrix, docs/ topic-tree until a second topic exists.
