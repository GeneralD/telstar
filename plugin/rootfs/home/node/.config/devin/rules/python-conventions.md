---
description: "Python conventions for this user's projects."
trigger: glob
globs:
  - "**/*.py"
  - "**/pyproject.toml"
  - "**/uv.lock"
---

# Python Conventions

The general philosophy (immutability, declarative iteration, guard-clause
`if`, past-participle naming) applies, rendered through Python idioms.
Python has no `const`, so express immutability with type hints
(`Final`, `tuple`, frozen dataclasses) rather than dogma.

## Never use a mutable default argument

**`def f(x=[])` / `def f(x={})` is an error** (the
`python-mutable-default` ast-grep rule is **error**-level). The default is
evaluated once at definition time and shared across every call, so the
list/dict accumulates state between calls. Default to `None` and build
inside the body.

```python
# Good
def append_tag(tag: str, tags: list[str] | None = None) -> list[str]:
    return [*(tags or []), tag]

# Bad — the default list is shared across all calls
def append_tag(tag, tags=[]):
    tags.append(tag)
    return tags
```

## Comprehensions over imperative loops

**Prefer comprehensions and generator expressions** to `for`-loop
accumulation — they eliminate the mutable accumulator and read as the
result they produce.

```python
# Good
names = [u.name for u in users if u.active]
total = sum(v.amount for v in values)

# Avoid — mutable accumulator
names = []
for u in users:
    if u.active:
        names.append(u.name)
```

Reach for `itertools` / `functools.reduce` for the cases comprehensions
can't express cleanly; keep nesting shallow (split a deeply nested
comprehension into named generators).

## `assert` is not runtime validation

**Never use `assert` for validating input or enforcing invariants in
production** (the `python-assert` rule flags it). `python -O` strips all
`assert` statements, so the check silently vanishes. Raise an explicit
exception instead. `assert` is fine in tests.

```python
# Good — survives -O
if amount < 0:
    raise ValueError(f"amount must be non-negative: {amount}")

# Bad — gone under python -O
assert amount >= 0, "amount must be non-negative"
```

## Type hints and dataclasses

- **Annotate public function signatures** — params and return type. Run a
  type checker (pyright / mypy) as a gate, not as decoration
- **Use `@dataclass` (with `frozen=True` for value objects)** instead of
  hand-written `__init__` boilerplate; it gives `__eq__` / `__repr__` free
- **Modern syntax**: `list[str]` / `dict[str, int]` over `typing.List`,
  `X | None` over `Optional[X]`, `Final` for module constants

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class Point:
    x: float
    y: float
```

## Trust `subprocess` output only after checking the exit code

A subprocess that *parsed* is not a subprocess that *succeeded*. Never
declare success from parseable stdout alone — a non-zero `returncode` with a
parseable-but-error-less body is still a failed call. Gate on the exit code
before returning `ok: True` or trusting the output.

- Prefer `subprocess.run(..., check=True)` and let the `CalledProcessError`
  propagate (or catch it and degrade to a clean `ok: False`), rather than
  reading `stdout` and hoping.
- When you need the output on failure too (so `check=True` is out), branch on
  `proc.returncode == 0` explicitly before treating `stdout` as valid — never
  on "did JSON parse" or "is stdout non-empty".
- **Security-critical for credential fetches.** A helper that resolves a
  secret (e.g. mirroring `op read`) must require `returncode == 0` before
  treating `stdout` as the token: a failed read leaves an *error string* on
  stdout that would otherwise be sent verbatim as a `Bearer` header.

```python
# Good — the exit code is the source of truth
proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
if proc.returncode != 0:
    return {"ok": False, "error": proc.stderr.strip()}
return {"ok": True, "data": json.loads(proc.stdout)}

# Bad — a failed call with a parseable body reads as success
return {"ok": True, "data": json.loads(proc.stdout)}  # returncode ignored
```

## Validate external input at the boundary

**Values crossing a boundary — user config, API/MCP tool arguments, CLI
input — are validated and normalized before use.** Never silently default
a bad value, and never pass it downstream to fail opaquely far from the
actual mistake.

Promoted from four recurring review findings (medallion
`python:validate-external-input`); the Swift sibling lives in
`swift-conventions.md` § "Normalize External Input at the Boundary":

- **Numerics**: range-check early with an explicit `ValueError`
  (`x, y >= 0`, `w, h > 0`); normalize `min`/`max` pairs into valid
  ascending order rather than trusting arrival order.
- **Domain-bounded thresholds** (channel values 0–255, percentages):
  bounds-check against the domain — out-of-range values often don't crash,
  they silently wash out the entire output.
- **Enum-like strings**: normalize with `.strip().lower()`, then reject
  unknown values with `ValueError` — never silently fall back to a default
  (a typo'd `"portrit"` must fail loudly, not render portrait).
- **Empty input**: reject consistently across every path and mode with the
  same error.
- **One shared helper** for normalization used by multiple entry points, so
  the boundaries can't drift apart.

```python
# Good — boundary rejects the actual mistake, loudly and early
def normalized_orientation(raw: str) -> str:
    value = raw.strip().lower()
    if value not in {"portrait", "landscape"}:
        raise ValueError(f"unknown orientation: {raw!r}")
    return value

# Bad — unknown value silently becomes portrait
orientation = "landscape" if raw == "landscape" else "portrait"
```

## Tooling

- **`ruff`** for lint + format, **`uv`** for env / dependency management —
  reflected in the `pyproject.toml` / `uv.lock` this rule attaches to
- Pin dependencies through `pyproject.toml`; let `uv.lock` capture the
  resolved set
