---
description: "Dart/Flutter conventions and toolchain gotchas for this user's projects (fvm, dart:io test behaviors, pubspec layout)."
trigger: glob
globs:
  - "**/*.dart"
  - "**/pubspec.yaml"
  - "**/.fvmrc"
---

# Dart & Flutter Conventions

## Toolchain (fvm)

- **Bare `dart` may not be on PATH.** These projects manage the SDK with fvm —
  run `fvm dart` / `fvm flutter`, never assume `dart` resolves. The SDK binary
  lives at `~/.local/share/fvm/versions/<ver>/bin/`.
- **Pub-cache global tool scripts invoke bare `dart` internally** —
  `format_coverage`, `build_runner`, and anything under
  `~/.local/share/pub-cache/bin/` fails with `dart: command not found` in fvm
  setups. Prepend `~/.local/share/fvm/versions/<ver>/bin` to PATH for that
  command instead of activating a different Dart.
- **Coverage flow**: `fvm dart test --coverage=<dir>` to collect, then
  `format_coverage --lcov --in=<dir> --out=<file>.lcov
  --packages=.dart_tool/package_config.json --report-on=lib` (after the PATH
  fix) to produce lcov.
- **`fvm dart test` cannot load Flutter-dependent tests.** Anything importing
  `dart:ui` or `flutter_test` fails at load — run `fvm flutter test` for those
  packages. Pure-Dart packages (no Flutter imports) are the ones `dart test`
  is for.

## dart:io behaviors that shape tests (verified by experiment)

- **`File.existsSync()` returns `false` for directories.** To cover an
  "exists but unreadable" branch (`on FileSystemException`), create a real
  file and `chmod 000` it — planting a directory at the path exits early on
  the `existsSync` check instead.
- **`WebSocket.add` on a closed peer does not throw** — the frame is silently
  dropped (verified for both RST'd and cleanly-closed sockets). "Send to a
  dead peer" error branches cannot be triggered through the public API; don't
  write tests that assume they can.
- **Blocking the event loop with `sleep()` does not reliably produce
  `Future.timeout` expirations.** After the isolate unblocks, connections
  queued in the OS backlog complete before the expired timer wins, so probes
  succeed anyway. To force a timeout deterministically, set the timeout
  itself to a tiny value (e.g. `Duration(microseconds: 1)`).
- **Writes to a client that sent RST can still succeed** (small responses land
  in kernel buffers). Don't assert `IOException` on a one-shot response to a
  dead client — it is timing-dependent.

## Functional style in Dart (this user's idiom)

The user's baseline (functional over OO, immutability, declarative chains —
see `code-philosophy`, which also glob-fires on `*.dart`) maps onto Dart 3
features directly; prefer them over imperative/OOP fallbacks. The exception
boundary is explicit: `if` beyond guard clauses, `for`/`while`, and mutable
locals are acceptable **only where a side effect is the function's primary
purpose** — IO, network calls, DB writes, file/socket handling — and even
there the effectful part is a thin shell over declarative value logic. A
function that computes should compute, not mutate.

- **Sealed classes + exhaustive `switch` are Dart's discriminated union /
  `Result<T>`** — the same slot `neverthrow` + `ts-pattern` fills in TS and
  `enum` fills in Rust. `sealed` gives compile-time exhaustiveness; missing a
  case is an analyzer error, not a runtime miss:

  ```dart
  sealed class Result<T> {}
  final class Ok<T> extends Result<T> { Ok(this.value); final T value; }
  final class Err<T> extends Result<T> { Err(this.error); final Object error; }

  // Exhaustive expression — no statements, no default:
  final label = switch (result) {
    Ok(:final value) => 'ok: $value',
    Err(:final error) => 'failed: $error',
  };
  ```

- **Choose between sealed `Result` and exceptions deliberately.** `Result` for
  expected failures the caller must handle (parse, validation, upstream I/O
  that is a normal outcome); `throw` for programmer errors and unreachable
  states. Don't wrap every function in `Result` to look FP — match the
  error idiom the package already exports.
- **Switch expressions and patterns**, not if-chains or statement switches:
  object patterns (`Ok(:final value)`), `when` guards, `if-case` for
  single-branch destructuring, `??`/`?.` chains over null branches.
- **Records** for small aggregates instead of one-off classes, and
  destructure at the binding site (`final (status, body) = response;`).
- **Extension methods** for domain-shaped fluent chains — the Dart-idiomatic
  way to keep pipelines readable (`.map`/`.where`/`.fold` on `Iterable`, plus
  a project extension when a step repeats). Prefer these over wrapping
  collections in helper classes.
- **Immutability**: `final` everywhere, `const` constructors + `const`
  collection literals when possible, `List.unmodifiable`/`Map.unmodifiable`
  at boundaries. Value objects get `copyWith`; reach for codegen (`freezed`)
  only where the package already uses it.
- **No TCO** — Dart does not optimize tail calls. Prefer `Iterable` chains or
  explicit loops over deep recursion for unbounded data (the recursion
  preference in `code-philosophy` is TCO-conditional).
- **`unawaited()`** marks intentionally-detached futures — never leave a
  `Future` floating silently (`unawaited_futures`/`discarded_futures` lints
  catch this). Cascade `..` stays for builder-style mutation only.

## Dependency direction — enforce with custom_lint

- Layer boundaries (`features → usecase → repository`, "Notifier never
  imports another Notifier", "no cross-feature imports inside repository/")
  belong in **`custom_lint` rules**, not READMEs. Convention-only boundaries
  drift; the lint makes the violation an analyzer ERROR in `dart analyze`.
- If the upstream project has a lint package that isn't published, **vendor
  the rule sources** into a small local package (e.g. `tools/lints/` or
  `packages/lints/`) and adapt the hardcoded path prefixes to this repo's
  layout (`repository/lib/src/` in a package-shaped repo becomes
  `apps/<app>/lib/repository/` in an app-shaped one). A `git:` path dep on a
  foreign monorepo's internal lint package is heavier and usually still
  misses because its path assumptions don't match.
- Wire it via `analyzer.plugins: - custom_lint` in `analysis_options.yaml`;
  keep a baseline allowlist (path → rule) for grandfathered violations so
  turning the lint on is green and only tightens.
- Match the project's own lint semantics — if it lints by path segment
  (`*/notifier/*`) rather than filename, port the same test so part-exported
  and helper files behave identically.

## Code style

- Keep packages Flutter-free unless they need it: pure-Dart packages get a
  plain `environment: sdk:` constraint and no `flutter:` deps — this is what
  makes `dart test` (and non-Flutter consumers) possible.
- Public API surface goes through the package barrel
  (`lib/<package_name>.dart` with `export 'src/...'`). Consumers must not
  import `src/` directly — a `show` clause on the export keeps helper-only
  symbols private.
- Tests live in `test/src/` mirroring `lib/src/`, with shared helpers in
  `test/helpers/`; groups are named `<class or function> → 正常系 / 異常系`
  and test names are Japanese in this user's repos.
- For uncovered-line triage, verify reachability through the public API
  before writing a test — defensive branches (post-`clamp` checks, OS-level
  socket-death paths) may be unreachable by construction; document that in
  the test or changelog rather than contorting the suite.
