---
description: "Ruby conventions for this user's projects."
trigger: glob
globs:
  - "**/*.rb"
  - "**/Gemfile"
  - "**/*.gemspec"
---

# Ruby Conventions

The general philosophy (immutability, declarative iteration, guard clauses,
past-participle naming) applies, expressed through Ruby idioms — blocks,
`unless`, and the Enumerable API.

## Guard clauses with `unless` / trailing conditionals

**Use `if` / `unless` for early exits only**, and prefer Ruby's trailing
modifier form. The body of a guard is `return`, `next`, or `raise` — never
business logic.

```ruby
# Good — guard clauses, idiomatic Ruby
raise ArgumentError, "name required" if name.nil?
return default unless data.any?

# Bad — if-as-control-flow wrapping logic
if valid?(name)
  do_a
  do_b
end
```

## Enumerable over manual loops

**Prefer `map` / `select` / `reject` / `reduce` / `each_with_object`** over
`each` with an external accumulator. Chain them; let the chain read as the
value it produces.

```ruby
# Good
names = users.select(&:active?).map(&:name)
total = items.sum(&:amount)

# Avoid — external mutable accumulator
names = []
users.each { |u| names << u.name if u.active? }
```

Use `each_with_object({})` (Ruby's `reduce(into:)` analogue) when building
a hash, to avoid returning the accumulator from each block iteration.

## Never swallow a rescue

**An empty `rescue` hides failures** (the `swallowed-error-ruby` ast-grep
rule flags it). Rescue the **specific** error class, handle it, and
re-raise or log with context — never bare-`rescue` everything into silence.

```ruby
# Good — specific class, handled
begin
  parse!(payload)
rescue JSON::ParserError => e
  logger.warn("bad payload: #{e.message}")
  nil
end

# Bad — swallows StandardError (and typos) silently
begin
  parse!(payload)
rescue
end
```

## Avoid N+1 in iteration

**Don't issue a query inside `each` / `map`** (the `n-plus-one-ruby` rule).
Eager-load the association (`includes`) or batch the lookup before
iterating.

```ruby
# Good — one query for the association
posts.includes(:author).each { |p| render(p.author.name) }

# Bad — one query per post
posts.each { |p| render(Author.find(p.author_id).name) }
```

## Predicates, bang methods, and freezing

- **`?` suffix for predicates** (`active?`, `empty?`), **`!` suffix** for
  the mutating / raising variant of a method (`save!`, `sort!`)
- **Freeze constants and string literals** that should not mutate
  (`TAGS = %w[a b].freeze`); put `# frozen_string_literal: true` on the
  first line (or immediately after the shebang in executable scripts)
- **Pin gems in the `Gemfile`** and keep the `.gemspec` declarative
  (metadata + dependency constraints, no procedural logic)
