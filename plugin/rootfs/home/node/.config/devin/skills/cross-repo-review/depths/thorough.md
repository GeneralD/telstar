# Depth: thorough

For paired PRs, large refactors, API contract changes, and breaking changes.
Paired PRs are automatically promoted to this level regardless of user selection,
because API contract mismatches directly cause production incidents.

Do not approve unless every item below has been verified. If uncertain
about any point, request clarification rather than assuming correctness.

Max findings: no limit

## ✅ Check

Everything in [standard](standard.md), plus:

- **Cross-PR API contract consistency**: field names, types, nullable,
  request/response structure, serialization format
- **Codebase consistency**: read and compare with similar existing
  implementations — verify same abstractions, same granularity
- **Edge case coverage**: empty arrays, null, max length, concurrent
  operations, Unicode, timezone boundaries
- **Performance impact**: N+1 queries, unnecessary allocations, behavior
  under large datasets, index usage on new queries
- **Breaking change blast radius**: impact on other services, clients,
  and downstream consumers. Are migrations backward-compatible?
- **Migration safety**: can it be applied with zero downtime? Does it
  require a deploy sequence (migrate → deploy → backfill)?
- **Invariant preservation**: does the change maintain existing invariants?
  Check preconditions, postconditions, and type-level guarantees
- **Concurrency safety**: race conditions, deadlocks, lock ordering,
  transaction isolation level appropriateness
- **Rollback plan**: if this change fails in production, can it be
  reverted without data loss or manual intervention?
- **Observability**: are errors logged with enough context to diagnose?
  Are new code paths covered by existing metrics/alerts?
- **Performance optimality**: not just "no obvious problems" but "is this
  the best approach?" — unnecessary copies, allocations, serialization
  round-trips, redundant queries. Suggest concrete improvements
- **Architecture fidelity**: does the implementation respect the project's
  layered architecture? No leaking of infrastructure into domain, no
  bypassing of established boundaries (Repository → UseCase → Handler).
  Check CLAUDE.md and architecture docs for the intended structure
- **Design aesthetics**: clean abstractions, symmetry between similar
  constructs, consistent naming across the PR, cohesive module
  boundaries. Code should read as if written by one mind — flag
  inconsistencies in style or granularity within the PR itself

## ⏭️ Skip

- (No restrictions — review from all angles)
