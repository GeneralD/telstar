---
description: "TypeScript/JavaScript conventions for this user's projects."
trigger: glob
globs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.js"
  - "**/*.jsx"
  - "**/package.json"
  - "**/tsconfig*.json"
---

# TypeScript Conventions

The general style (`const` over `let`, `map`/`filter`/`reduce` over loops,
guard-clause-only `if`, past-participle naming) lives in
`code-philosophy.md` and already uses TypeScript for its examples. This
file covers the **type-system** discipline that file does not.

## No `any` — reach for `unknown`

**`as any` is banned** (the `noisy-typescript` ast-grep rule flags it). When a
value's type is genuinely unknown, type it `unknown` and narrow before use.
`any` disables type-checking transitively; `unknown` forces a check.

```typescript
// Good — unknown + narrowing
const parsed: unknown = JSON.parse(raw);
if (typeof parsed === "object" && parsed !== null && "id" in parsed) { ... }

// Bad — any infects every downstream usage
const parsed = JSON.parse(raw) as any;
parsed.whatever.deeply.nested; // no error, no safety
```

Enable `strict` in `tsconfig.json` (implies `noImplicitAny`,
`strictNullChecks`, etc.).

## Model with unions, not `enum`

**Prefer discriminated unions and `as const` objects over `enum`.** TS
`enum` emits runtime code, has surprising numeric coercion, and is not a
plain type. A union is erasable and exhaustively checkable.

```typescript
// Good — discriminated union, exhaustive switch
type Shape =
  | { kind: "circle"; radius: number }
  | { kind: "rect"; w: number; h: number };

const area = (s: Shape): number => {
  switch (s.kind) {
    case "circle": return Math.PI * s.radius ** 2;
    case "rect": return s.w * s.h;
  }
};

// Good — const object instead of enum
const Status = { active: "active", archived: "archived" } as const;
type Status = (typeof Status)[keyof typeof Status];
```

## `satisfies` over annotation when you want both

**Use `satisfies` to validate a literal against a type while keeping its
narrow inferred type.** A plain `: T` annotation widens; `satisfies`
checks without widening.

```typescript
// Good — checked AND keys stay literal
const routes = { home: "/", login: "/login" } satisfies Record<string, string>;
routes.home; // type is "/" not string

// Loses literal precision
const routes: Record<string, string> = { home: "/", login: "/login" };
```

## Readonly by default

**Mark data immutable at the type level** — `readonly` fields,
`readonly T[]`, `Readonly<T>`, `as const` for literals. This makes
the immutability the philosophy asks for enforceable, not just a habit.

```typescript
// Good
type Config = { readonly name: string; readonly tags: readonly string[] };
```

## No swallowed errors, no non-null `!`

- **Never write an empty `catch`** (`swallowed-error-*` ast-grep rules) — handle,
  rethrow, or at minimum log with context
- **Avoid the non-null assertion `!`** — narrow with a guard clause
  instead; `x!.y` lies to the compiler and crashes at runtime

```typescript
// Good — guard, then use
const user = users.find((u) => u.id === id);
if (!user) throw new Error(`user not found: ${id}`);
return user.name;

// Bad — non-null assertion
return users.find((u) => u.id === id)!.name;
```

## Schemas accept only what the consumer can render

**A validator's accept-set must match the expressive power of whatever
consumes the data.** A field the schema validates but the renderer ignores
— or a value the renderer cannot represent — is not "extra safety"; it is a
mis-render waiting to ship, and it passes validation on the way in.

Promoted from four recurring review findings (medallion
`schema:consumer-contract`):

- **Cap by the consumer's capacity, from one source of truth.** A palette of
  four colors means at most four series — derive the schema's limit from
  the palette constant, don't restate the number.
- **Reject values the layout cannot express.** A duplicated `x` within one
  bar series means the later bar covers the earlier one; a string longer
  than the layout supports overflows. Both belong in `superRefine`, not in
  a runtime surprise.
- **Require uniqueness only where the consumer needs identity or cannot
  disambiguate.** React keys must uniquely identify siblings; coordinates need
  uniqueness only when that renderer cannot represent overlaps. Stacked or
  intentionally overlapping layouts may accept duplicate positions.
- **Validate the input the consumer actually interprets** — a field the
  schema polices while the renderer ignores it teaches callers a contract
  that isn't real.

**How to apply**: when writing or extending a schema, read the consumer
first and ask what it does with each field; every accepted value must have
a defined rendering.

## Numeric fields carry finite, domain-appropriate bounds

**A bare `z.number()` (or an unguarded numeric parameter) admits `NaN`,
`Infinity`, and — through UI bindings — `undefined`; every one of them
poisons downstream math.** Promoted from three recurring review findings
(medallion `schema:numeric-finite-bounds`): a stated area of `0` producing
a zero calibration scale, a cleared `bind:value` input persisting an invalid
record, and a degenerate divisor turning a viewport width into `Infinity`.

- **Schema level**: Require `.finite()` by default on numeric fields; add
  positivity (`.positive()`), non-negativity (`.nonnegative()`), or range bounds
  when the domain requires them (e.g., scale factors, counts, dimensions).
- **Function level**: Validate `Number.isFinite(x)` (and domain bounds such as
  `x > 0` for divisors or scale factors) before using an externally-supplied
  number in a formula; excluding invalid values beats propagating `NaN` into
  medians and aggregates.
- **UI level**: `required` on numeric inputs **and** a submit-time guard —
  one `undefined` field must not invalidate the entire persisted document
  (the schema rejects the whole record on the next load, silently
  discarding all user work, not just the bad field).

## A Cast or Type Annotation Is Not Validation

**A parser's generic cast (`as T`), `Number(x)`, and a file-existence check
all assert a shape without checking it — validate the actual runtime value
before trusting it as the type it claims to be.**

Promoted from 3 recurring review findings (medallion
`ts:validate-external-input`):

- **A parser's generic cast (`as T`) does not check the value.**
  `readYaml<Client>(...)` types the return as `Client` but performs no
  runtime check — `confidential: "false"` (a string) passes the cast and is
  then truthy under a bare `if (client.confidential)`. Compare explicitly
  (`=== true`) and add a test asserting the field's actual runtime type.
- **`Number(x)` treats "missing" as "zero", not as invalid.** `Number(null)`
  and `Number("")` both evaluate to `0` — a valid-looking value — so an
  absent header or empty string silently passes a `>= 0` guard as real data.
  Reject `null`/empty explicitly before the numeric conversion.
- **Existence is not usability.** A file check (exists / is-a-regular-file)
  proves the artifact is present, not that its content is valid for its
  declared purpose (e.g. actually decodable) — verify the content itself
  before recording the artifact as done.

**How to apply**: when a value crosses a real boundary (parsed config,
external API/header, uploaded file) and its type is asserted rather than
checked, add the explicit runtime check the assertion skipped.

## Imports & test hygiene

- **Use `import type { … }`** for type-only imports so they erase cleanly
  and bundlers don't keep the module
- **Never commit `it.only` / `fit` / `describe.only`** — the
  `test-leftover-*` ast-grep rules are **error**-level because a stray `.only`
  silently disables every other test in CI
- **Prefer `.includes(x)`** over `indexOf(x) !== -1` (auto-fixable lint)
