---
description: "How gh CLI pagination actually works — REST --paginate vs manual GraphQL pageInfo loops, totalCount checks, nested connections. Load when fetching lists through gh api or GraphQL, and before concluding any fetched list is complete."
trigger: model_decision
---

# `gh` Pagination — REST and GraphQL Are Not the Same Problem

Injected when a `gh api` / GraphQL call is about to run. The always-on
essence in `devin/rules/git-workflow.md` carries the two-line disposition;
this file is the full mechanics, so they do not sit in every session.

## Private repository access

Use `gh` rather than direct URL access for private repos:

- `gh api` for API endpoints
- `gh repo view` for repository information
- `gh pr view` / `gh issue view` for specific resources

## REST — `--paginate` does the work

**Always pass `--paginate` to `gh api` when fetching lists** (comments, PRs,
issues, reviews, …). The default page size is 30; without it, everything past
the first page is silently dropped. There is no error and no warning — the
result simply looks complete.

## GraphQL — pagination is YOUR responsibility

**`--paginate` does not apply to GraphQL.** When querying connection fields
(`reviewThreads`, `comments`, `nodes`, `issues`, `pullRequests`, …), `first: N`
fetches exactly N and stops. There is no automatic continuation. Either:

- Set `first: 100` **and** query `totalCount` + `pageInfo { hasNextPage endCursor }`,
  then loop with `after: $cursor` until `hasNextPage` is false, **or**
- Verify the result count equals `totalCount`, and re-query with pagination
  when it doesn't.

**Before drawing any conclusion from a GraphQL list, confirm you fetched all
of it.** A PR with 110 review threads silently returns 100; "I verified all my
threads" against that subset misses 4, and the user-visible damage is real.

This applies to nested connections too — `comments(first: 20)` inside a thread
truncates the same way, so long threads (>20 replies) need pagination on the
inner connection as well.
