# Depth: standard

For typical feature additions and bug fixes. Read the diff carefully and
check overall quality. Do not approve lightly — leave at least one
actionable suggestion even when the code is broadly correct.

Max findings: 3-5

## ✅ Check

Everything in [quick](quick.md), plus:

- **Design validity**: separation of concerns, layer violations, unnecessary coupling
- **Test coverage**: happy path, error cases, and boundary values covered
- **Project conventions**: alignment with CLAUDE.md / CONTRIBUTING.md rules
- **Pattern consistency**: matches granularity and structure of similar existing implementations
- **Error handling**: errors not silently swallowed, correct HTTP status codes
- **Nullable / type safety**: proper Option handling, appropriate use of serde(default)
- **Micro-optimizations**: flag clearly suboptimal choices (e.g., O(n^2) when
  O(n) is trivial), but frame as suggestions rather than blockers
- **Future extensibility**: if the design paints itself into a corner or
  violates open-closed principle, note it as a suggestion
- **Comment / documentation gaps**: missing doc comments on public APIs,
  outdated comments that contradict the code, misleading names
- **Refactoring opportunities**: duplicated logic, overly long functions,
  god objects — suggest extraction or simplification

## ⏭️ Skip

- Purely cosmetic formatting preferences already handled by a formatter
- Naming bikeshedding on internal/private identifiers
