---
description: "Worked recipes for code that consumes external input — parse guards, delimiter traps, path confinement, bounded reads, verdict mapping, ambient-env pinning. Load when reading, reviewing, or writing code that parses files, URLs, args, or stdin, splits text, reads subprocess output, or consumes ambient environment state."
trigger: model_decision
---

# Data From Outside — Parsing, Splitting, Paths, and Size

Injected when reading code that consumes external input: a deserializer, a
URL or argument parser, stdin, a subprocess's output, an unbounded read, or
the ambient environment. The essence lives in `development-practices.md`;
these are the worked recipes.

Eight disciplines, one chapter, ordered by how the input fails you:

1. The parse **succeeded** → guard the shape before touching it.
2. The parse **raised** → catch what it actually raises.
3. The parse did **neither** → a delimiter is not a boundary.
4. The value is a **path** → confine it.
5. The value is **large** → bound the memory.
6. The outcome is handed **onward** → absent, failed, and empty stay distinct.
7. The exact value **does not fit** → reject, widen, or degrade visibly. Never
   substitute silently.
8. The value came from the **ambient environment** → pin it; never inherit
   config, env, or the checkout into a proof or a target.

## Guard the Shape of Boundary Data Before Access

**Never assume the shape of externally-parsed data — guard type, length,
and element types before `.get` / indexing / unpacking.** Parser output,
API/MCP arguments, config values, and upstream API responses all change
shape over time; an unguarded access turns a shape change into an opaque
`AttributeError` / `IndexError` / `TypeError` that leaks a traceback (and
machine-local absolute paths) to the caller.

Promoted from three recurring review findings (medallion
`parsing:guard-shape-before-access`):

- Guard `isinstance(x, dict)` before `x.get(...)`, and `len(p) > i` before
  `p[i]` — an upstream envelope is not a schema guarantee.
- Before unpacking (`left, right = pair`), verify it is a 2-element
  list/tuple and validate element types (int-ness, `bool` exclusion, sign),
  then raise one labeled, explicit `ValueError` instead of leaking the raw
  `TypeError`.
- When several entry layers need the same guard (a compose layer and an MCP
  layer), centralize it in a shared helper so shapes are policed
  identically.
- This guards the shape of a **successful** parse. Catching the parse
  **failure** is a separate discipline — see the next section.

Result: a shape change degrades to a clean, detectable `ok: false` /
`ValueError` instead of an incident.

## Catch What the Parser Actually Raises

**A function documented to fail closed — return `None`, emit `ok: false`,
exit 0 silently — must catch the exception its parser genuinely raises, not
a convenient superset that reads plausible.** The guard looks correct in
review, passes every well-formed test, and fails open on exactly the
malformed input it was written for.

Promoted from three recurring review findings (medallion
`parsing:catch-parser-error-type`):

- `yaml.safe_load` raises `yaml.YAMLError`, which is **not** an `OSError` or
  `ValueError` subclass — `except (OSError, ValueError)` lets a malformed
  config crash the caller instead of degrading.
- `urllib.parse.urlparse` / `.hostname` raises `ValueError` on a malformed
  URL (an unbalanced IPv6 bracket, `https://[::1/`) — a helper contracted to
  return `None` on bad input must catch it, or the CLI leaks a traceback
  where it promised a clean `ok: false`.
- The shell analog: under `set -euo pipefail`, `var=$(printf … | jq …)`
  propagates jq's parse-error status and aborts the script. A hook
  contracted to exit 0 on malformed stdin needs `|| true` on the extraction
  so bad input degrades to an empty value.

**How to apply**: look up what the parser's own docs say it raises, and name
that type. When the parser is a subprocess rather than a library, its
failure arrives as an exit status — neutralize it explicitly at the
capture site.

## A Delimiter Is Not a Boundary

The two sections above assume the parse either succeeded or raised. This one
is the case where it does **neither**: splitting free-form text on "the
delimiter" assumes the delimiter never appears *inside* a record or value. It
does — and the split still succeeds, producing plausible garbage that no
exception, no type error, and no schema check will report.

Promoted from four recurring review findings (medallion
`parsing:robust-token-extraction`):

- **Split on the record separator, not on whitespace.** `sudo -l` rows
  contain spaces (`(ALL) NOPASSWD: /usr/bin/find -exec /bin/sh`), so a
  whitespace split tears one row into several bogus matches. Split on the
  newline or comma that actually separates records, and let fields keep their
  spaces.
- **Don't assume a fixed token position.** Enumeration output may lead with a
  name, lead with a path, or trail metadata, so `parts[0]` is a guess that
  looks right on the sample you tested. Select by *shape* instead — the first
  path-like token (then basename it), else the first non-flag word.
- **Guard the positions where the delimiter is data.** A sentence splitter on
  `[。.!?]` cuts `7.5` into `7.` / `5` — a number the reader misreads — and
  turns `!?` into a lone `?`. Split only after the **last** character of a
  delimiter run, and never at a delimiter sitting between digits.
- **The boundary sits after whatever closes the record, not after the
  delimiter.** `「大切です。」次へ` split right after `。` strands `」` at the
  head of the next unit, leaving an unmatched bracket on both sides. Consume
  the trailing closers before cutting — and leave genuinely ambiguous ones
  (`"` and `'` open and close with the same character) out of the set rather
  than guessing.

**How to apply**: before writing the split, name one concrete input where the
delimiter appears inside a field. If you can name one, the naive split is
already wrong — and it is exactly the input your tests won't have.

## Confine Every Path That Comes From Outside

**Any path field in externally-supplied data is untrusted — resolve it
through one shared confinement policy, and apply that policy to EVERY
such field.** A ledger row, a config value, and a hand-authored document
are all attacker-or-accident-controlled the moment they leave your code.

Promoted from three recurring review findings (medallion
`security:path-confinement`):

- **Reject absolute paths and `..` escapes before joining.** A CSV row
  reading `../victim` otherwise escapes the output dir and the cleanup
  step deletes an unrelated file.
- **Resolve symlinks (`realpath`) before comparing — and don't reopen by
  name afterwards.** A string-only containment check passes for a symlink
  that sits under the base directory but points outside it. Resolving it
  only moves the hole: between the `realpath` and the open or unlink, a
  concurrent writer can swap the symlink and redirect the operation out of
  the base. Make the confined step **atomic** — traverse with
  directory-relative, no-follow opens (`openat` + `O_NOFOLLOW`,
  `os.open(..., dir_fd=)`, `Dir::open` in Rust) and then operate on the
  handle you validated, never on the path string you validated.
- **Reject non-regular files** (FIFO, device, directory) when the
  consumer will read them — handing a FIFO to a subprocess reader hangs
  it forever, inside the base dir or not.
- **Write the policy once.** Two hand-written copies of the same check is
  exactly how one field ends up with no check at all: the confinement
  applied to `visual.dataFile` was simply missing on its sibling
  `narration.audioFile` in the same document.

**How to apply**: enumerate every path-typed field of the untrusted
document first, then route them all through the single helper — don't
harden the field the bug report named and stop there.

## Bound Memory When Reading External Input

**Never materialize an unbounded input in full — file, request body, or
image.** The code works on every input you test with, then a large one
arrives and the process balloons or dies; nothing in review flags it
because the happy path is byte-for-byte correct.

Promoted from three recurring review findings across two projects
(medallion `resource:bounded-memory-read`):

- **Comparing two files**: `readFileSync(a).equals(readFileSync(b))`
  allocates more than twice the file size at once. A fixed-window
  (e.g. 64 KiB) sequential compare runs in constant memory — and gets to
  stop reading at the first difference.
- **Hashing**: `readFile` + length-prefix concatenation doubles the
  allocation too. `stat` the size first, write the prefix, then stream
  the body through the hash.
- **Network input**: validate size **before** materializing.
  `Content-Length` can be forged, so read the stream with a cumulative
  cap instead of trusting the header before `arrayBuffer()`. For
  images, pass `resizeWidth`/`resizeHeight` to `createImageBitmap` so
  the decode itself downscales instead of materializing full
  resolution.

**How to apply**: at every point external bytes become a value, ask what
bounds the allocation. If the answer is "the input's own size", switch
to a windowed or streaming form — the constant-memory version is
usually also the faster one.

## Absent, Failed, and Empty Are Three Different Answers

The chapters above decide what happens *at* the boundary; this one decides
what you hand onward. **Collapsing "there is nothing", "the read failed", and
"there are zero items" into one value destroys the distinction the caller
branches on** — and the caller then takes the branch reserved for one of the
other cases. Nothing looks wrong locally: every one of these returns a
perfectly valid value.

Promoted from three recurring findings across three projects
(medallion `api:distinguish-absent-from-invalid`):

- **A missing record and a corrupt record are not the same 404.** Answer
  "absent" and "present but unreadable" with different statuses. A client
  that reads both as absent concludes it may create the row, and overwrites
  the broken data it should have preserved.
- **`.catch(() => [])` turns a failure into "0 items".** The screen then
  shows the same empty state it shows on success, so the user re-submits
  instead of retrying. Keep failure as its own state, offer a retry, and
  reserve the empty view for a *successful* zero-row result.
- **Gate a fallback on the validated result, not on presence.** "The array
  had rows" is still true when every row fails validation — exactly when the
  second source was needed. Branch on what survived validation, not on what
  arrived.

**How to apply**: at each `return` a caller will branch on, ask which of the
three outcomes it encodes. If one value carries more than one, split it — a
distinct status, a tagged union, a separate error channel — before the caller
has to guess which it got.

### Reading a Status Into a Verdict — the Mirror Image

The same collapse happens on the consumer side, in the code that turns a
response into a decision. Promoted from three findings across three projects
(medallion `error:overloaded-code-observe-state`):

- **A blanket `.catch(() => null)` reads every failure as "does not exist".**
  A 500, a timeout, an outage all render the not-found page, and monitoring
  sees nothing. Branch on the real status: only the genuine negative is the
  verdict; rethrow the rest.
- **One code covering several outcomes proves none of them.** When a source
  answers the same code for "done", "never started", and "in progress",
  retrieve the real state and treat only terminal values as verdicts — never
  default the undecided rest to the benign one.
- **A mapper keyed on a single code misses the source's other "nothing here"
  answers.** `GET /x/{id}` validates the id as a UUID and answers 422 before
  any lookup, so a mapper that turned only 404 into null sent `/x/not-a-uuid`
  to the error boundary instead of a 404. Enumerate the answers the endpoint
  actually gives for "the URL names nothing", map exactly those, and rethrow
  everything else. Beware that the reject code is usually shared: the same 422
  also covers a bad query param, header, cookie, or dependency, so the status
  alone does not identify which field failed. Either read the error's field and
  location and treat only the id's failure as absence, or first establish that
  the id is the endpoint's sole source of 422 — the bullet above applies to
  this code too.

**How to apply**: derive the mapping from the source's real answer set, not
from convention — list the statuses that mean the negative verdict, treat
each as the verdict, and let every status outside the list stay an error.
"Everything is absent" is never that list. "Only 404 is absent" often is the
right list, and just as often is the convention asserted without checking —
what makes it correct is having read the endpoint, not having guessed well.
So confirm the singleton rather than widening it: adding a second status the
source never means that way collapses a real error into absence just as the
blanket catch does.

## Out of Range Is Not Automatically a Rounding Instruction

Every chapter above assumes you keep the value the caller supplied. This one
covers what happens when the contract requires that exact value but the next
stage cannot represent it. **Quietly reshaping an exact, contract-bearing input
to fit fabricates a value nobody asked for, and downstream cannot tell the
substitute from the real thing.** This is different from a boundary whose
documented contract explicitly normalizes a value, such as applying a safety
floor to a user-configurable buffer size.

Promoted from three recurring findings across three projects
(medallion `data:no-silent-clamp`):

- **Clamping an out-of-domain coordinate invents a position.** Pinning a value
  to the edge of the representable range yields a point that is in range,
  plausible, and wrong. Widen the domain so the real value can be expressed,
  or reject it.
- **Truncating a fractional count manufactures a different quantity.**
  `int(8.5)` is 8 at *every* site that applies it, so the validation, the
  filename, and the generated artifact all agree on the wrong number and the
  build finishes clean. Check integrality **before** the cast, not after.
- **A "best effort" fallback that returns a different artifact is a silent
  substitution too.** A fillet the geometry kernel refuses, swallowed into
  "return the sharp edge and log a warning", ships a part that contradicts its
  own drawing — the warning lives in a console nobody reads, not in the output.

**How to apply**: first ask whether normalization is part of the documented
boundary contract. If it is, normalize once at that boundary and make the rule
explicit. Otherwise, when the exact value will not fit, name the three options
out loud — **reject**, **widen the domain**, or **degrade visibly** — and pick
one. Degrading is legitimate only while the output is still marked
provisional, and only when the degradation reaches the artifact the consumer
inspects; a log line is not visible degradation. Once the input is settled,
raise.

## Ambient State Is Outside Data — Pin It, Don't Inherit It

The chapters above cover values that arrive through a parser or a stream. This
one covers the values that arrive without any call at all: the environment
block a process inherits, the rc file a tool reads on its own, the repo-level
config, the checkout the command happens to run in. **Whenever a command's
output is a proof — a deletion gate, a bound, a target — or a guard decides
"already set, skip loading the source", ambient state can move the answer**,
and the failure is invisible on the author's machine, where the ambient
default happens to be the permissive one.

Promoted from five recurring findings across three projects (medallion
`subprocess:sanitize-ambient-env`):

- **Strip the tool's whole config namespace, not the names you know.**
  `icann-rdap` honors `RDAP_BASE_URL` / `RDAP_BASE`, redirecting even a normal
  query to a caller-chosen server and defeating a URL guard. Build an explicit
  sanitized `env=` for the subprocess that drops every `RDAP_*` variable —
  robust to flags that do not exist yet.
- **The same redirect arrives through the tool's config file**, so an env strip
  alone is not the fix; neutralize the file-based path too. `curl` reads the
  user's `curlrc` unless `-q` comes first — the bound asserted in a comment is
  fictional whenever ambient config can move it.
- **Pin the flags that decide completeness.** `git status --porcelain` used as
  a deletion proof is silently weakened by a repo or global
  `status.showUntrackedFiles=no` (and `=normal`, which folds a whole untracked
  directory into one entry): a file the proof never saw is deleted by the
  `--force` that proof unlocked. Pass `--untracked-files=all`.
- **Pin the target from the task's own subject.** A review skill that accepts
  a PR URL wrote a bare `gh issue create`, which resolves against the
  checkout, so the follow-up landed in whatever repo was on disk — and a port
  that re-derived the target via `gh repo view` on the checkout reintroduced
  the same default one layer up. Carry `-R owner/repo` from the URL.
- **A "load only when unset" guard makes the inherited value the truth.** A
  bootstrap step skipped `env.ps1` whenever `OLLAMA_MODELS` was already in the
  process environment — but a shell that never sourced the profile inherits
  the User-scope value the step exists to reconcile, so a stale value became
  the wanted one and every later run agreed with it. When the canonical
  source is idempotent, load it unconditionally.

**How to apply**: for each command whose output gates a decision, ask what env
var, rc file, repo-level config, or working directory could change it, then
pin those in the call — flags spelled out, a sanitized environment built, the
target carried from the subject — rather than inheriting whatever the caller
had. For each `if not set: load` guard, ask where a pre-set value could come
from; if the answer includes the state being reconciled, drop the guard.
