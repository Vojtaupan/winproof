# Prior art

Written before the first line of code, and kept honest afterwards.

**We do not claim nobody has built this.** Parts of it exist, and anyone can find them in an
afternoon. Being caught overstating novelty would cost more than the novelty is worth.

## What exists on the audit side

Single-purpose CRLF checkers, each doing exactly one of winproof's fifteen checks:

- [`erclu/check-crlf`](https://github.com/erclu/check-crlf) — a GitHub Action that checks for CRLF
  line endings.
- [`gi-org-pl/check-crlf-action`](https://github.com/gi-org-pl/check-crlf-action) — fails if any
  tracked file contains CRLF.
- [`zonob77/crlf-check`](https://github.com/zonob77/crlf-check) — a PowerShell script for the same.

Adjacent linting that overlaps at the edges:

- [`rhysd/actionlint`](https://github.com/rhysd/actionlint) — a static checker for GitHub Actions
  workflows. It is thorough about workflow syntax and expressions; it does not ask whether a
  platform is tested or whether a gate can go red.
- Various eslint rules touch individual constructs (empty catches, `typeof window` checks) but none
  reason about Windows reachability.

## What exists on the remedy side, and why it is the argument for this tool

The ecosystem is saturated with fixes for exactly the defects winproof detects:

| | | |
|---|---|---|
| [`cross-env`](https://github.com/kentcdodds/cross-env) | 6,524★ | because `FOO=1 cmd` is not valid on cmd.exe |
| [`rimraf`](https://github.com/isaacs/rimraf) | 5,852★ | because `rm -rf` is not a Windows command |
| [`shx`](https://github.com/shelljs/shx) | 1,872★ | because POSIX shell builtins are not there |
| `cross-spawn`, `run-script-os`, `npm-run-all2`, `pathe`, `@stdlib/utils-convert-path` | | same disease, different organ |

Every one of these is a patch a maintainer applied after already knowing about the problem. None of
them tells a maintainer which problems they currently have.

## The claim we make

Not "first". Three narrower things, each checkable:

1. **The whole class, not one check of it.** Fifteen checks across the git index, npm scripts and CI
   configuration, rather than a single-purpose CRLF gate.
2. **Findings gated on reachability.** A POSIX-ism that cannot execute on Windows is not reported as
   a defect. Nothing above does this, and it is the difference between a tool people keep and a tool
   people mute.
3. **A published false-positive rate**, measured against a labelled corpus, with a release gate that
   blocks on a single false accusation — and a test that sabotages the gate to prove it can fail.

If any of that turns out to be wrong, this file is where the correction goes.
