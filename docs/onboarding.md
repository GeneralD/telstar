# Onboarding a repo to telstar

Onboarding is one action: **install the `telstar-review` GitHub App on the
repo** (or on the whole owner — "All repositories" covers every current and
future repo). The App's webhook delivers `pull_request` and `issue_comment`
deliveries straight to the Worker's `/webhook`; nothing — no workflow file,
no secrets — lands in the consumer repo.

## Prerequisites (operator-side, one-time)

- A deployed telstar Worker (`https://<worker>.<account>.workers.dev`) with
  the App secrets (`TELSTAR_APP_ID`, `TELSTAR_APP_PRIVATE_KEY`) and
  `TELSTAR_WEBHOOK_SECRET`.
- The App's own settings: webhook URL `…/webhook`, the same webhook secret,
  subscriptions `pull_request` + `issue_comment`.

## Steps (per repo or owner)

1. Install the App — personal account: **Settings → Integrations →
   Applications → telstar-review → Configure**, or the App's public install
   page. "All repositories" is the no-maintenance choice.
   An org needs an **org owner** to approve the install — members can only
   request it.
2. Open a PR — a `telstar-review[bot]` `COMMENT` review follows (allow for
   container cold start). Nothing else to configure.

## Repo policy lives worker-side

The `TELSTAR_OWNER_POLICY` secret carries an `owners` map keyed by
repo-owner login — a `wrangler secret`, not a repo file, because owner names
are deployment facts:

```jsonc
{"owners": {"myorg": {"authors": ["alice"]}, "me": {"authors": ["*"]}},
 "unlisted": "deny"}
```

A listed owner reviews only PRs authored by the named logins — the org case
where the App is installed org-wide but only one member's PRs should trigger
reviews (`"*"` allows every author). `"unlisted": "deny"` drops events from
owners absent from the map entirely — required when the App is public, since
any account can install one. An unset secret allows all owners, which is the
right default for a private app (an install is itself authorization) and for
OSS clones running their own instance. Changing the policy is a secret
update + redeploy, never a consumer-side file.

## Behavior worth knowing before it surprises you

- **No App install → no webhook → nothing happens.** The webhook path is
  fail-quiet by construction: GitHub only delivers to installed repos.
- **Unsigned or out-of-policy traffic costs nothing.** `/webhook` verifies
  `X-Hub-Signature-256` before parsing; dropped events answer
  `200 {status:"ignored"}` so GitHub does not retry them.
- **Duplicate deliveries and same-head re-triggers are deduped** in the
  per-PR runner (`duplicate-delivery`, `already-reviewed`) — a redelivery or
  a `synchronize` on an unchanged head never starts a second container. The
  delivery GUID lives outside the body HMAC, so the runner dedups the signed
  payload's fingerprint too: a captured body replayed under a fresh GUID
  still drops. A same-head `duplicate` while a job runs is silent for
  automatic events; only an explicit comment command gets the
  "already running" note, because the webhook and the Actions caller both
  deliver every automatic event.
- **Freshness is checked at serialized admission.** The runner resolves the
  live PR before accepting a job — a delayed or out-of-order delivery whose
  head the PR has moved past (`stale head`), that was closed, or that went
  draft is dropped next to the supersede decision it protects, so it cannot
  displace a newer job.
- **Drafts:** `opened`/`synchronize` on a draft fire nothing;
  `ready_for_review` does. Comment commands on a draft PR do fire — an
  explicit command is explicit.
- **Bots:** bot-authored PRs and bot comments are ignored (also keeps
  `telstar-review[bot]`'s own output from re-triggering).
- **PRs and comment commands are spend-gated:** on the webhook path only
  `pull_request` authors and commenters whose `author_association` is
  `OWNER`, `MEMBER`, or `COLLABORATOR` fire a review — a signed delivery
  proves the event is real, not that the account behind it may start a
  billed container.

## The Actions caller — optional trigger only

The `consumer/` workflow (caller + `TELSTAR_URL`/`TELSTAR_SHARED_SECRET`
secrets) still works and is the only path that offers per-repo
**repo-variable** overrides today: `TELSTAR_MODEL` and `TELSTAR_COMMAND`
are read by the Actions run, which webhooks bypass. Add the caller only
when a repo needs those variables — the review itself is identical.

Consumers pinning the reusable workflow should follow the `telstar-review.yml`
tag rules: `@v1` floats with releases; immutable `@v1.x.y`/`@<sha>` pins must
bump in step with the caller (an undeclared `workflow_call` input fails at
queue time).

## Onboard order

1. `.config` (private) — deliberately first: it exercises the private-repo
   edge (App install + private clone, no Actions minutes involved).
2. `sl` — the second repo the local patrol covers.
