---
description: "Haskell conventions and toolchain gotchas for this user's projects (ghcup, cabal v2, record-field collisions, printf ambiguity, req/TLS)."
trigger: glob
globs:
  - "**/*.hs"
  - "**/*.cabal"
  - "**/cabal.project"
---

# Haskell Conventions

## Toolchain (ghcup)

- **ghcup manages BOTH `ghc` and `cabal`** — install each via
  `ghcup install ghc <v>` / `ghcup install cabal <v>`. Do not mix in
  Homebrew `cabal-install` or a mise/aqua `cabal` shim: ghcup-managed
  cabal pairs correctly with the ghcup `ghc`, and a second provider
  shadows it on PATH.
- **mise cannot provide `ghc`** — the `mise-ghcup` plugin expects its own
  ghcup binary and there is no arm64 `ghc` in conda. Route all Haskell
  toolchain questions to ghcup; use mise only for non-Haskell tools.
- Stack is an alternative, not the default: `.cabal` files are the shared
  format, so cabal-v2 (nix-style, the current default) + `index-state`
  gives reproducible builds without a second store. Prefer plain cabal.
- First `cabal` run needs `cabal user-config init` (creates
  `~/.config/cabal/config` and downloads the Hackage index).

## Project Layout & Build

- Standard stanzas: `library` (hs-source-dirs `src`), `executable`
  (`app/Main.hs`), `test-suite` (`test/Spec.hs` + `other-modules`).
- `default-language: Haskell2010`, `ghc-options: -Wall`; keep the build
  warning-free — fix warnings as they appear, don't accumulate them.
- Every `hs-source-dirs` entry must exist with at least a stub, or the
  configure step warns.
- Build/test/run: `cabal build all --enable-tests`, `cabal test`,
  `cabal run <exe>`, `cabal list-bin <exe>` for the binary path.

## Language / Code Style

- **Record-field names share one namespace per module.** Two records with
  the same field name collide (e.g. `experimentId` on both `Experiment`
  and `Variant`). Prefix variant fields (`variantId`,
  `variantExperimentId`) rather than enabling `DuplicateRecordFields`.
- **`Text.Printf.printf` returns `PrintfType`** — calls embedded in larger
  expressions or `Maybe` folds go ambiguous (`No instance for
  (PrintfArg …)`). Anchor with an explicit `:: String` annotation or a
  typed helper (e.g. `optMetric :: String -> Maybe Int -> String`).
- **Keep domain rules pure and separate from IO.** State machines and
  scoring live in a `Rules` module as `Either Text` functions and
  transition tables; command code calls them, doesn't re-encode them.
  This is what makes them cheap to hspec.
- `Data.Maybe.mapMaybe` exists — don't re-implement it locally.
- Aeson for JSON: `DeriveGeneric` + explicit `ToJSON`/`FromJSON`
  instances; don't also derive `Generic`-based instances (duplicate).
- **HTTP: `req`** works well on macOS — pulls in `crypton`/`http-client-tls`
  (native TLS, no system OpenSSL needed). Wrap calls in `try` and handle
  `HttpException`; never hardcode tokens — read from env.

## Gotchas Seen in Practice

- `optparse-applicative`: `<**> helper` belongs inside `info`, on the
  parser argument — `info (parser <**> helper)` not `info parser <**> helper`.
- CLI enum readers: use `maybeReader` and reject unknown values — never
  silently default.
- `subparser` + `command` composes with `mconcat`/`(<>)` for several
  subcommands under one group (e.g. `exp new` + `exp close`).
