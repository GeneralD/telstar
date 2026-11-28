---
description: "Swift conventions for this user's projects."
trigger: glob
globs:
  - "**/*.swift"
  - "**/Package.swift"
---

# Swift Conventions

## Protocol Conformance via Extension

**Declare protocol conformance in a separate extension, not on the struct/class
declaration itself.** This keeps the type declaration focused on stored
properties and init, while protocol implementations are grouped in labeled
extensions.

```swift
// Good — conformance separated from declaration
public struct ServiceHandlerImpl {
    public init() {}
    private let label = "com.generald.lyra"
}

extension ServiceHandlerImpl: ServiceHandler {
    public func install() -> ServiceInstallResult { ... }
    public func uninstall() -> ServiceUninstallResult { ... }
}

// Bad — conformance mixed into declaration
public struct ServiceHandlerImpl: ServiceHandler {
    public init() {}
    private let label = "com.generald.lyra"
    public func install() -> ServiceInstallResult { ... }
    public func uninstall() -> ServiceUninstallResult { ... }
}
```

Benefits:

- Type declaration is a quick summary of stored state
- Protocol implementations are visually grouped and can be collapsed
- Multiple protocol conformances each get their own extension
- Compiler ensures the type as a whole satisfies every protocol requirement (requirements may be split across extensions, but the union must be complete)

## Computed Property vs Function

**Prefer computed properties over zero-argument functions when there are no side
effects and no expensive computation.** A value derived from existing state
without mutating anything is a property, not an action.

```swift
// Good — computed property: no side effects, lightweight lookup
var existingConfigPath: String? { findConfigFile()?.path }
var isLocked: Bool { /* flock check */ }

// Bad — function for the same purpose
func existingConfigPath() -> String? { findConfigFile()?.path }
func getVersion() -> String { bundle.version }

// Good — function: has side effects or expensive computation
func acquire() -> Bool { /* opens file, acquires flock, writes PID */ }
func fetchNowPlaying() async -> NowPlaying? { /* network/IPC call */ }
```

When adding a member to a protocol, ask: "Does calling this change anything?"
If not, it should be a `var … { get }`.

## Access Control in Extensions

**Prefer `private` over `fileprivate` in extensions whenever the symbol is
only used within the same type.** Since Swift 4, `private` declared in a
type or its same-file extensions is visible to all same-file extensions of
that **same type** — which is usually the scope you actually want. Use
`fileprivate` only when access from a *different* type in the same file is
required.

| modifier | scope |
|---|---|
| `private` | enclosing declaration ＋ same-file extensions of that **same type** |
| `fileprivate` | the entire file (any declaration) |

```swift
// Good
extension Foo {
    private func helper() { ... }
}

// Unnecessary
extension Foo {
    fileprivate func helper() { ... }
}
```

## Clock Injection for Testability

**Never use `Date()`, `Date.now`, `Timer.scheduledTimer`, or `ContinuousClock.now`
directly.** Inject a clock via `@Dependency(\.continuousClock)` (from
swift-dependencies) and use it for all time-dependent operations. In tests,
use `ImmediateClock` to make time pass instantly.

```swift
// Good — injectable clock
@Dependency(\.continuousClock) private var clock

func elapsedTime(for np: NowPlaying) -> TimeInterval? {
    guard let base = np.rawElapsed, let ts = np.timestamp else { return base }
    return base + np.playbackRate * clock.now.duration(to: .now).seconds
}

// Bad — hard-coded Date()
func elapsedTime(for np: NowPlaying) -> TimeInterval? {
    guard let base = np.rawElapsed, let ts = np.timestamp else { return base }
    return base + np.playbackRate * Date().timeIntervalSince(ts)
}
```

This applies to:

- `Task.sleep` → `clock.sleep`
- `Date()` / `Date.now` → `clock.now`
- `Timer.scheduledTimer` → async loop with `clock.sleep`
- `ContinuousClock.now` for measurements → injected clock

In tests:

```swift
let model = withDependencies {
    $0.continuousClock = ImmediateClock()
} operation: {
    MyModel()
}
// All sleeps and time checks resolve instantly
```

### Waiting in Tests — Observe a Signal, Never Guess Timing

Clock injection covers time-dependent code you control. It does **not** make a
real actor, `TaskGroup`, or subprocess finish synchronously. A fixed sleep used
to wait for that work is a bet on the scheduler: too short becomes flaky under
CI load, while too long is dead wall-clock in every run.

Expose and await the event that proves completion. Attach the observer before
starting the subject so a fast result cannot race past the test:

```swift
let succeeded = expectation(description: "title loaded")
let observation = presenter.$titleState
    .dropFirst()
    .sink { state in
        guard state.isSuccess else { return }
        succeeded.fulfill()
    }

presenter.start()
await fulfillment(of: [succeeded], timeout: 3)
withExtendedLifetime(observation) {}
```

The timeout is a failing guardrail, not a delay on the passing path. Keep it
generous enough for a loaded runner; success returns as soon as the signal
arrives.

The same rule applies when timing is load-bearing for the test's **premise**.
Do not encode "the slow probe answers second" with a 50 ms delay or an
unsynchronized Boolean. Gate it on the fast probe's actual completion with an
`AsyncStream`, continuation, actor-isolated gate, or expectation. This turns
ordering into a fact and remains valid under Swift 6 strict concurrency.

External readiness has the same shape: wait for the marker the subject writes
(a pid/ready file, a `receiveCancel` handler firing), never a guessed spawn
time. If polling is the only available API, put it in a test-only helper with
an injected real clock, make timeout throw or fail the test, and propagate
cancellation rather than swallowing it with `try?`.

**The one legitimate long sleep** is one that *is* the subject under test — a
stand-in for a request parked on its timeout, there to be cancelled. It never
elapses on the passing path; its duration bounds how long a regression takes
to surface, and is not a wait the suite pays.

## Prefer `struct` over `class`

**Default to `struct`; reach for `class` only when reference semantics are
genuinely required.** A stateless type — a pass-through gateway, a factory,
a provider wrapping system calls — is a `struct`, full stop. Value types get
`Sendable` for free (no `@unchecked`), have no identity to reason about, and
match the immutability-first philosophy.

`class` is justified ONLY by one of:

- **Shared mutable state** that must be one instance (a lock, a connection,
  an accumulating cache) — e.g. a gateway holding `OSAllocatedUnfairLock`
- **`deinit`-based cleanup** — resource teardown tied to object lifetime
  (e.g. an engine that must destroy OS handles when dropped)
- **Framework requirements** — `ObservableObject` presenters, `NSObject`
  subclasses, ObjC interop, availability-erasure as `AnyObject`
- **Identity semantics** — the code must distinguish "same instance" from
  "equal value"

Watch for **cargo-culted classes**: a new implementation mirroring an
existing class-based sibling inherits `final class` even when its own body
is stateless. The sibling's class-ness usually has a private justification
(mutable lock state, deinit) that the new type does not share — check the
checklist above against the NEW type's body, not the template's.

```swift
// Good — stateless pass-through: struct
public struct CoreAudioTapGateway { public init() {} }

// Good — class justified by mutable lock state
public final class DarwinGateway: @unchecked Sendable {
    private let lockState = OSAllocatedUnfairLock(initialState: LockState())
}
```

## Use `static` Sparingly; Never a Caseless `enum` Namespace

**Be conservative with `static`.** Swift is object-oriented at its core; the
preferred functional style layered on top makes the defaults **instances** (OO)
and **free, top-level functions** (FP) — not type-level statics.

`static` is acceptable **only when it expresses the type *itself* / metadata** —
facts about the `enum` / `class` / `struct` as a type:

- a type identifier or descriptive constant
- protocol-required statics (`static func ==` for `Equatable`,
  `CaseIterable.allCases`, …)

`static` used as a **bag of free functions** is not.

### Never a caseless `enum` as a namespace

An `enum` models **enumerated cases** (a sum type). A caseless `enum` whose only
members are `static` abuses the construct just to get a non-instantiable bag of
functions.

```swift
// Bad — caseless enum used as a static-only namespace
enum GeodesicGeometry {
    static let edges: [Edge] = buildEdges()
    private static func buildEdges() -> [Edge] { ... }
}

// Good — free functions (the FP default for pure helpers)
let geodesicEdges: [Edge] = buildGeodesicEdges()
private func buildGeodesicEdges() -> [Edge] { ... }

// Good — a real sum type; cases are never the target of this rule
enum Severity { case required, optional }
```

Replace a static-only `enum` by context, in this order:

1. **Free (top-level) functions** — the FP default for a loose collection of pure
   helpers.
2. **A real `struct` / `class`, instantiated and passed explicitly** — the OO
   default for cohesive state + behavior.
3. **Dependency injection** (swift-dependencies `@Dependency`, see *Clock Injection
   for Testability* above) — when an instance must be shared widely, inject it;
   never reach for global access.
4. **If a pure namespace is genuinely required** — a `struct` with
   `private init() {}`, or an `extension` on the relevant type. Not an `enum`.

This convention deliberately rejects the caseless-`enum` namespace even though it
is a common Swift idiom (an enum with no cases is non-instantiable for free). It is
a matter of style, not correctness — don't "fix" it back.

### Avoid singletons

A singleton is an **inferior pattern**: it forces manual lifetime management (the
instance lives forever), couples call sites to global state, and hurts
testability. Reaching for one is usually a **smell — an architectural defeat**.
When shared state or behavior is genuinely required, **inject it** (DI, above)
instead of exposing a global `static let shared`. A singleton is a reluctant last
resort; if you find yourself wanting one, reconsider the architecture first.

## Entity Module — Pure Data Only

**Entity types must contain zero logic.** No computed properties with
conditional logic, no init with parsing, no static factory methods with
branching. Entity is pure data: stored properties, Codable/Sendable/Equatable
conformance, and memberwise init only.

If you find logic in Entity (e.g., `LyricsContent.parseSyncedLyrics`,
`FetchState.value`), move it to the appropriate implementation module
(UseCase, Presenter, etc.).

Consequence: **Entity requires no tests.** If Entity needs tests, that's a
signal that logic has leaked in and should be extracted.

## Normalize External Input at the Boundary

**Values read from user config (or any external input) must be normalized
at the decode boundary — never trusted downstream.** One normalization
site beats scattered defensive checks: every consumer receives
already-valid values.

Promoted from three recurring review findings (medallion
`swift:validate-external-input`):

- **Floor-clamp numerics** that have a hard validity floor:
  `bar_count >= 1`, `fft_size >= 64` — pick safety floors that keep the
  engine mathematically sound.
- **Order range pairs, don't just clamp them.** A `min`/`max` pair from
  config can arrive inverted, equal, or non-positive — normalize into a
  valid ascending `min < max` before analysis, or the downstream math
  silently degenerates.
- **Guard `Double` before `Int(Double)`.** The conversion **traps at
  runtime** on NaN, ±infinity, and overflow — check `isFinite` and clamp
  into a safe range before converting config-sourced doubles (timeouts,
  sizes, rates).

```swift
// Good — one boundary normalization at config decode
let fftSize = max(64, config.fftSize)
let (minFreq, maxFreq) = normalizedRange(config.minFreq, config.maxFreq)
let timeout = config.timeout.isFinite
  ? Int(config.timeout.clamped(to: 1...3_600))
  : defaultTimeout

// Bad — raw config value handed to the engine; Int() traps on NaN/inf
let timeout = Int(config.timeout)
```

## Resident Component Lifecycle — Idempotent Start, Gated Resume

For long-lived components that a host or the system starts and stops repeatedly —
reactive interactors holding Combine/watch subscriptions, screensaver and
wallpaper views, background media surfaces.

Promoted from four recurring review findings (medallion
`swift:idempotent-lifecycle-start`):

- **`start()` must be idempotent.** Guard on the stored token/subscription
  (or an explicit `isStarted` flag) so a double `start()` never registers
  duplicate watches or Combine sinks.
- **`stop()` must clear the state `start()` keys off.** A leftover applied
  sentinel or stale subscription makes the next `start()` with the same
  config a silent no-op — capture/monitor/playback never re-arms. Clearing
  on stop also means `start()` re-registers, so any "register once" comment
  is stale the moment this pattern lands.
- **Teardown is unconditional; resume is gated on host intent.** Extra
  teardown triggers (window occlusion, view detach, visibility loss) may
  always stop the component. Resume only through a host-intent flag
  (set by `startAnimation`-style calls, cleared by the stop call), so a view
  reattached *after* a deliberate stop stays idle.
- **An ambiguous signal is teardown-only.** If a signal cannot distinguish
  "temporarily hidden" from "dismissed" (occlusion-visible is the classic),
  never let it resume: stop on non-visible, do nothing on visible, and leave
  resume authority solely with the host's start call. A dismissal path often
  leaves the intent flag still set, so intent-gating alone cannot save you —
  resuming there re-spins the decoder the teardown just released (the idle
  leak the teardown existed to kill).

Model two independent states — *host intent* (start/stop) and *observed
condition* (visible/attached). Tear down the instant either goes false;
resume only when intent says run AND the signal is unambiguous. Keep every
transition idempotent so overlapping host callbacks and observer races
collapse safely.

## Coverage Attribution — Where Live Construction Belongs

llvm-cov attributes a **default-argument thunk to the module that declares
it**, and a lazy closure's body to the file that writes it — never to the
caller. A zero-arg `init()` or defaulted parameter that builds a live
dependency (an API session, `URLSession.shared`, a `Process`) therefore
leaves unreachable-by-test lines inside the covered module whenever
every test passes the dependency explicitly — the tests exercise only
the injected init, so the default's thunk never runs and the live
closure's body sits dead. Promoted from the lyra
coverage sweep (#362–#370).

- **No live construction in default args of coverage-measured modules.**
  The thunk is generated on the declaring side; every call site that
  passes the argument explicitly still leaves the default uncovered.
- **Live construction lives in a `convenience init`, or in an excluded
  wiring module** when the closure body itself cannot be exercised (a
  network-session factory). The `convenience init` closures run whenever
  any production-path test reaches the injected call site, so they are
  covered for free.
- **The injected seam is a function value, not a protocol**, when the
  wrapped surface is one call — `addPeriodicTimeObserver`,
  `Bundle.module.url`, `CGWindowListCopyWindowInfo`, `Process.run`.
  Protocols earn their keep at two or more calls.

```swift
public convenience init() {
    self.init(helperResourceURL: {
        Bundle.module.url(forResource: "media-remote-helper", withExtension: "swift")
    })
}

init(helperResourceURL: @escaping @Sendable () -> URL?) {
    self.helperResourceURL = helperResourceURL
}
```

### Seam recipes that survive the OS boundary

- **Registration "adders"** — wrap the observer/monitor registration call
  (`player.addPeriodicTimeObserver`, `NSEvent.addGlobalMonitorForEvents`,
  `NotificationCenter.addObserver`) in an injected function value. The
  *callback body* stays in the impl, so a spy that captures the handler
  and fires it covers the dispatch logic; the adder's own body is covered
  by any production-path test that reaches registration.
- **Resource and OS queries** — inject `() -> URL?`,
  `() -> [[String: Any]]?`. A `nil`-returning spy covers the guard-else;
  the live provider is covered by tests that reach the lookup.
- **Race windows** — inject the step *between* the two sides
  (`spawnProcess: (Process) throws -> Void` sitting between registration
  and `markLaunched`). A spy that parks on a semaphore until task
  cancellation lands, then launches for real, widens a nanosecond race
  into a deterministic hit — and proves the kill path on real state.
- **Seam signatures: `@Sendable` nonisolated** — an `@MainActor`-typed
  function value cannot be passed to `Optional.map` or other nonisolated
  call sites, but a `@Sendable` one composes everywhere and still calls
  fine from the main actor.

## Re-check the Gate After Every Await — a Stale Task Can Still Resume

**A `Task` that was cancelled, superseded, or disconnected while it was
suspended can resume anyway, and the code after the `await` then runs on a
decision made before the suspension.** Cancellation is cooperative: an awaited
call that honors it (`Task.sleep`, `URLSession`) throws and unwinds at the
`await`, but one that ignores it returns normally, an error swallowed by
`try?` or a `catch` falls through, and a disconnect, a stop, or a replacing
start never cancels anything at all. On every one of those paths the guard that let the task start is stale when it resumes;
mutating shared state from there is the bug. Promoted to gold
from three findings across three projects (medallion
`async:guard-cancelled-before-mutate`):

- A load replaced by a newer load kept running after its `AsyncStream` was
  cancelled, and its cleanup deleted the video the newer load was playing.
- A teardown gate (`token != nil`, `isCancelled`) checked outside the lock
  still let a publish slip out after `stop()` had returned.
- A Mach look-up still in flight when `disconnect()` ran adopted the port it
  found afterwards, and the "disconnected" transport came alive again.

**How to apply**:

- **Issue a generation when the operation starts, compare it after.**
  `Task.isCancelled` covers only cancellation; a disconnect, a stop, or a
  replacing start is a *generation bump* the resumed task must notice too.
  Give the owner a counter (or a token identity) and bump it atomically on
  every start and every teardown, taking the new value as this operation's
  epoch. Merely reading the current value is not enough: two overlapping
  starts with no teardown between them would read the same epoch, and the
  older one would pass every later check. Treat a mismatch as "give the
  result back and do nothing".
- **Compare inside the same critical section that mutates.** A check on the
  calling context followed by a hop to the lock or the executor leaves a
  window in which the teardown can land. Repeat the comparison inside the
  lock / the queued executor block, right before the write, so the gate and
  the mutation are atomic.
- **Return the resource when the gate fails.** A port, a lease, a file handle,
  or a downloaded file obtained by the stale task is still a real resource:
  release it on the failed-gate path, never just drop the reference.

```swift
// The newest load wins: a slower, replaced load must not overwrite or clean up
// after the one that superseded it.
func load(_ item: Item) async throws {
    let epoch = generation.next()          // atomic bump: a newer load supersedes this one
    let result = try await fetch(item)
    try state.withLock { state in          // gate and write share one critical section
        guard generation.value == epoch else {
            result.release()               // stale: give the resource back, change nothing
            throw CancellationError()
        }
        state.current = result
    }
}
```
