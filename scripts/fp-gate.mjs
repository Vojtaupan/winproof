// The false-positive gate. No entry-point guard on purpose: greenrot's gate
// silently did nothing because its guard evaluated false on Windows, so this
// script has no branch that can skip the work. It runs, or it errors.
import { scoreCorpus, formatGateResult } from '../src/gate/score.ts';
import { CASES } from '../corpus/cases.ts';

const result = scoreCorpus(CASES);
process.stdout.write(`${formatGateResult(result)}\n`);
process.exit(result.passed ? 0 : 1);
