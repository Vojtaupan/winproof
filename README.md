# winproof

**Which constructs in this repo break when a Windows developer clones it?**
Proves it, or says it could not.

```
npx winproof
```

```
  breaks   package.json:7   B8   script "test": sets an environment variable inline
                                 (`NODE_ENV=test`). cmd.exe has no such syntax and will look
                                 for a program by that literal name
  breaks   scripts/ci.sh:1  A7   shebang line ends with a carriage return - the interpreter is
                                 looked up as "/bin/sh\r" and the error will name anything but this
  risky    .github/workflows/ci.yml:1  D17  this package claims Windows support
                                 (ecosystem-default) but no CI job has ever run on a Windows
                                 image - the platform is never tested

2 constructs that break on Windows, across the 214 files I could evaluate - 1 worth a look
```

## Why this exists

The ecosystem's answer to Windows portability has been **remedies, not diagnosis**.
[`cross-env`](https://github.com/kentcdodds/cross-env) exists because `FOO=1 cmd` is not valid on
cmd.exe. [`rimraf`](https://github.com/isaacs/rimraf) exists because `rm -rf` is not a Windows
command. [`shx`](https://github.com/shelljs/shx) exists because POSIX shell builtins are not there
at all. Millions of downloads a week, every one of them a patch applied by a maintainer who already
knew.

Nothing told them which of these defects their repo *currently has* — and the person who finds out
is a stranger who clones the repo, hits the error, and quietly walks away without opening an issue.

## What it checks

**Any repo, any language** — these need nothing but the git index:

| | |
|---|---|
| **A1** | Two tracked paths differing only in case — the checkout itself breaks |
| **A2** | Reserved device names: `CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9` |
| **A3** | Characters Win32 refuses: `:` `*` `?` `"` `<` `>` `\|` |
| **A4** | A trailing dot or space — Windows strips it, so the name stops matching |
| **A5** | Paths that exceed `MAX_PATH` under a realistic checkout root |
| **A6** | Symlinks, which need Developer Mode or an elevated shell |
| **A7** | A shebanged script committed CRLF, or with no `.gitattributes` rule pinning it |

**Node repos** — npm runs `scripts` through cmd.exe on Windows, which is the whole basis of these:

| | |
|---|---|
| **B8** | Inline env prefix — `FOO=1 cmd` |
| **B9** | Commands cmd.exe does not have — `rm`, `cp`, `mv`, `touch`, `chmod`, `ln`, `which`, `cat`, `sed`, `export`, `mkdir -p` |
| **B10** | Absolute POSIX paths — `/tmp`, `/usr`, `/dev/null` |
| **B11** | Command substitution — `$(...)` and backticks |
| **B12** | Single-quoted arguments, which cmd.exe does not strip |
| **D17** | The repo claims Windows support and no CI job has ever run there |
| **D18** | A Windows CI job carrying `continue-on-error: true` — it runs and cannot go red |

## What makes it trustworthy

**Findings are gated on reachability, not pattern-matching.** A `rm -rf` inside a script only ever
invoked by a Linux-only CI job is not a defect, and a package whose `os` field excludes `win32` has
documented a boundary rather than shipped a bug. Both are reported as `SAFE` with the reason, which
`--explain` will show you. **Unproven reachability is `UNKNOWN`, never an accusation.**

**There is a deliberate no-op list.** `&&` and `||` are valid on cmd.exe. Module specifiers are
always POSIX-style. Node normalises forward slashes handed to `fs`. These are where naive tools
generate the noise that makes people uninstall them, so they are enforced by tests rather than
promised in a README.

**The tool cannot claim your repo works on Windows** — absence of known-bad constructs is not proof
of portability. So there is no repo-level "clean": the headline always says what it could *not*
evaluate alongside what it could.

```
no Windows-breaking constructs across the 214 files I could evaluate; 9 I could not
  (4 parse failure, 5 reachability undetermined)
```

**Measured false-positive rate: 0.00%** — zero false `BREAKS` across 17 labelled corpus cases
producing 10 real `BREAKS`. The gate blocks release on a single false positive, and a test
deliberately sabotages the gate to prove it can go red.

## Usage

```
winproof [path]              audit a repo (default: .)

--json                       machine-readable report
--sarif                      SARIF 2.1.0 for GitHub code scanning
--explain                    also show what was seen and not counted, and why
--strict-reachability        prove reachability for every script rather than assuming
                             lifecycle scripts are run on Windows
--no-color                   plain output
```

Exit codes, so CI inherits the ethic:

| | |
|---|---|
| `0` | No breaking constructs, nothing left unevaluated |
| `1` | Breaking constructs found |
| `2` | Could not vouch — unknowns present, or nothing was analysed |

`1` outranks `2`: a proven accusation is more actionable than an admission of ignorance.

## Design

Read-only against the target repo. Zero LLM calls, zero network — every verdict is deterministic,
so two people running it on the same commit get the same report. Zero runtime dependencies. Node
>= 20.

## Prior art

See [PRIOR-ART.md](PRIOR-ART.md). Short version: single-purpose CRLF checkers exist, and eslint has
scattered adjacent rules. What is not covered is the whole class, gated on reachability, with a
published accuracy number.

## License

MIT
