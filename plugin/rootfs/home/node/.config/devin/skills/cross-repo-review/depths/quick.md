# Depth: quick

For Devin bot docs PRs, typo fixes, dependency version bumps, and other trivially small changes.

Max findings: 1-2

## ✅ Check

- **Implementation consistency**: Do referenced functions, types, and endpoints actually exist?
- **Obvious bugs**: off-by-one, null dereference, infinite loops, unwrap on Option/Result
- **Security**: hardcoded secrets, SQL injection, XSS
- **Copy-paste errors**: typos, duplicate lines, leftover debug code or TODOs
- **Build breakage**: missing imports, unused variables in warn-as-error environments

## ⏭️ Skip

- Code style, naming conventions, formatting
- Test coverage and test design
- Architecture and design decisions
- Performance optimization opportunities
- Documentation prose quality
- Consistency with existing patterns (whether it introduces new patterns)
