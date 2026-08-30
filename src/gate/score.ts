/**
 * The false-positive gate's scorer.
 *
 * Deliberately a pure module of its own, separate from the script that runs it.
 * greenrot's gate silently did nothing for a while because its entry-point
 * guard evaluated false on Windows - a gate that could not go red, inside the
 * gate that exists to stop things that cannot go red. Splitting the scorer out
 * means the logic is directly testable and the runner has no branch to get
 * wrong.
 */

import { analyze, type CollectedRepo } from '../analyze.ts';

/**
 * The contract a corpus case must satisfy. Defined here rather than in the
 * corpus so the dependency points inward: the gate owns the shape, the corpus
 * supplies instances.
 */
export interface CorpusCase {
  name: string;
  why: string;
  repo: CollectedRepo;
  strict?: boolean;
  /** Check ids legitimately expected at BREAKS. Anything else is a false positive. */
  expectBreaks: string[];
  /** Check ids expected at RISKY. Not gated, but recorded. */
  expectRisky?: string[];
}

export interface CaseResult {
  name: string;
  /** BREAKS verdicts the case did not license. These are the accusations. */
  falsePositives: { check: string; file: string; line: number; message: string }[];
  /** Expected BREAKS the tool failed to produce. Recorded, not gated. */
  missed: string[];
}

export interface GateResult {
  cases: CaseResult[];
  totalBreaks: number;
  totalFalsePositives: number;
  totalMissed: number;
  /** The number that ships in the README. */
  falsePositiveRate: number;
  passed: boolean;
}

export function scoreCorpus(cases: readonly CorpusCase[]): GateResult {
  const results: CaseResult[] = [];
  let totalBreaks = 0;
  let totalFalsePositives = 0;
  let totalMissed = 0;

  for (const c of cases) {
    const { findings } = analyze(c.repo, { strict: c.strict ?? false });
    const breaks = findings.filter((f) => f.verdict === 'BREAKS');
    totalBreaks += breaks.length;

    const licensed = [...c.expectBreaks];
    const falsePositives: CaseResult['falsePositives'] = [];

    for (const f of breaks) {
      const i = licensed.indexOf(f.check);
      if (i === -1) {
        falsePositives.push({ check: f.check, file: f.file, line: f.line, message: f.message });
      } else {
        licensed.splice(i, 1);
      }
    }

    totalFalsePositives += falsePositives.length;
    totalMissed += licensed.length;
    results.push({ name: c.name, falsePositives, missed: licensed });
  }

  return {
    cases: results,
    totalBreaks,
    totalFalsePositives,
    totalMissed,
    falsePositiveRate: totalBreaks === 0 ? 0 : totalFalsePositives / totalBreaks,
    // BREAKS is an accusation. One false one blocks release; a miss does not.
    passed: totalFalsePositives === 0,
  };
}

export function formatGateResult(r: GateResult): string {
  const lines: string[] = [];
  for (const c of r.cases) {
    for (const fp of c.falsePositives) {
      lines.push(`  FALSE POSITIVE  ${c.name}  ${fp.check}  ${fp.file}:${fp.line}  ${fp.message}`);
    }
    for (const m of c.missed) lines.push(`  missed          ${c.name}  ${m}`);
  }
  lines.push('');
  lines.push(
    `${r.cases.length} cases - ${r.totalBreaks} BREAKS - ` +
    `${r.totalFalsePositives} false positive(s) - ${r.totalMissed} missed`);
  lines.push(`false-positive rate: ${(r.falsePositiveRate * 100).toFixed(2)}%`);
  lines.push(r.passed ? 'GATE PASSED' : 'GATE FAILED - a false BREAKS blocks release');
  return lines.join('\n');
}
