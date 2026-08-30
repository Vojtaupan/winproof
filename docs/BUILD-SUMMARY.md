# winproof — build summary, 2026-08-30

Phases 1-7 of `_system/plans/2026-08-30-winproof.md`, built in one session.

## State

| | |
|---|---|
| Tests | **113 passing** |
| Typecheck | clean (`strict`, `noUncheckedIndexedAccess`) |
| False-positive gate | **0 false BREAKS on 17 labelled cases producing 10 real BREAKS — 0.00%** |
| Self-audit | clean at `--strict-reachability`, against the built artifact |
| Runtime dependencies | **zero** |
| Checks implemented | **15 of 19** (A1-A7, B8-B12, D17-D18) |
| Branch | `night/winproof`, not pushed |

## What is NOT built

- **Checks C13-C16** — the JS/TS source scanner (path concatenation, hardcoded `/tmp`,
  `process.env.HOME`, unguarded POSIX binaries). This is the only piece needing a runtime
  dependency (`acorn` + `acorn-walk`) and was deliberately deferred: the CLI was built first so the
  other 15 checks could be dogfooded against real repos, which is where the defects below came from.
- **Phase 8** — the study across popular npm packages.
- **Phase 9** — publish. The GitHub repo has deliberately **not** been created and nothing has been
  pushed: that is an outward-facing action and Vojtech's call, not something to do while he is away.

## Two defects found during the build

**1. The honesty gate accused the tool of doing nothing.** The first self-audit printed
*"no files were analysed - is the path right?"* against a repo it had just scanned correctly. The
gate inferred coverage from the findings list, so a genuinely clean repo — zero findings — read as
zero coverage.

This is the mirror image of the defect greenrot shipped (an *empty* run claiming to be clean), and
it comes from the same root cause: **conflating what was found with what was examined.** Coverage
is now an explicit, separately-counted value, and the denominator is units examined. Three tests
pin it, including one asserting that zero coverage still refuses even with zero findings.

**2. A false positive in B10, caught by writing the test first.** `POSIX_SYSTEM_PATHS.find(p =>
t.endsWith(p))` meant a relative path like `./scripts/dev` was accused of being `/dev`, and
`src/etc` of being `/etc`. A POSIX system path only counts when it is **absolute**, after any
redirection operator is stripped. This is now a corpus case in its own right.

## One true positive worth keeping

Run against **noterot**, winproof reported `scripts/scrub-check.sh` as RISKY: LF line endings with
no `.gitattributes` rule pinning them. Verified by hand — noterot has **no `.gitattributes` at
all**, and the file is LF.

On a Windows clone with `core.autocrlf=true` that script becomes CRLF, the shebang breaks, and the
scrub gate dies silently while CI stays green. That is precisely the failure recorded in
`windows-ci-prettier-crlf` — the scar this tool was built because of. It found a live instance of
its own founding defect on the first dogfood run.

`greenrot` (91 files) and `probative` (59 files) came back clean, which is the stated dogfood
limitation holding exactly as predicted: the author develops on Windows, so his own repos are the
least likely to carry these defects. The labelled corpus carries the weight.

## Deviation from the plan, recorded

Task 10 (CLI) was built before Task 9 (source scanner). The CLI unlocks dogfooding against real
repos, and the source scanner is the only component requiring a runtime dependency. If the build
had to stop early, a working tool over 15 checks beats 19 checks nobody can run — which is the
phase-boundary rule from the design applied to task ordering.

## Before publishing

- Re-verify `winproof` is free on npm. The check was 2026-08-30 and a stale registry check is not a
  check. Test the de-hyphenated form too (`win-proof`); npm's typosquat similarity check only runs
  at publish time.
- Build C13-C16 first, or ship 15 checks and add the source scanner as the first post-launch PR.
- Do not write "nobody has built this" anywhere. See `PRIOR-ART.md`.
