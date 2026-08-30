#!/usr/bin/env node
/**
 * winproof CLI.
 *
 *   winproof [path] [--json|--sarif] [--explain] [--strict-reachability]
 *
 * Exit codes carry the ethic into CI:
 *   0  no BREAKS, nothing unevaluated
 *   1  BREAKS found
 *   2  could not vouch
 */

import { analyze } from '../analyze.ts';
import { collect, NotARepo } from './collect.ts';
import { renderHuman } from '../core/report/human.ts';
import { renderJson } from '../core/report/json.ts';
import { renderSarif } from '../core/report/sarif.ts';
import { exitCode } from '../core/honesty.ts';

const USAGE = `winproof - which constructs in this repo break when a Windows developer clones it

  winproof [path]              audit a repo (default: .)

  --json                       machine-readable report
  --sarif                      SARIF 2.1.0 for GitHub code scanning
  --explain                    also show what was seen and not counted, and why
  --strict-reachability        prove reachability for every script rather than
                               assuming lifecycle scripts are run on Windows
  --no-color                   plain output
  -h, --help                   this

exit: 0 provably clean - 1 breaking constructs found - 2 could not vouch
`;

export function main(argv: readonly string[]): number {
  const args = [...argv];

  if (args.includes('-h') || args.includes('--help')) {
    process.stdout.write(USAGE);
    return 0;
  }

  const json = args.includes('--json');
  const sarif = args.includes('--sarif');
  const explain = args.includes('--explain');
  const strict = args.includes('--strict-reachability');
  const color = !args.includes('--no-color') && process.stdout.isTTY === true;

  const positional = args.filter((a) => !a.startsWith('-'));
  const repoPath = positional[0] ?? '.';

  let result;
  try {
    result = analyze(collect(repoPath), { strict });
  } catch (err) {
    if (err instanceof NotARepo) {
      process.stderr.write(`winproof: ${err.message}\n`);
      return 2;
    }
    throw err;
  }

  const { findings, coverage } = result;

  if (sarif) process.stdout.write(`${renderSarif(findings)}\n`);
  else if (json) process.stdout.write(`${renderJson(findings, coverage)}\n`);
  else process.stdout.write(renderHuman(findings, coverage, { color, explain }));

  return exitCode(findings, coverage);
}

// `import.meta.main` is not available on Node 20, which is our floor.
const invokedDirectly =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('cli.js') || process.argv[1].endsWith('cli.ts'));

if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}
