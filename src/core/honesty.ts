/**
 * The honesty gate.
 *
 * This tool has an asymmetry that greenrot does not: **absence of known-bad
 * constructs is not proof of portability.** We can prove a construct breaks on
 * Windows; we can never prove a repo works there. So there is no repo-level
 * SAFE - only construct-level - and the headline is always bounded by what we
 * actually managed to evaluate.
 *
 * Every reporter must route through headline(). No reporter may print a clean
 * claim this module refused.
 */

import type { Finding, UnknownReason } from './verdict.ts';

export interface Summary {
  /** Findings that reached a proven verdict: BREAKS, RISKY or SAFE. */
  decided: number;
  breaks: number;
  risky: number;
  unknown: number;
  unknownByReason: Partial<Record<UnknownReason, number>>;
}

/**
 * What the run actually examined.
 *
 * This must be counted separately from findings, and dogfooding proved why: a
 * genuinely clean repo produces zero findings, and a gate that infers coverage
 * from findings then reports "no files were analysed" - accusing itself of
 * having done nothing. The denominator is units examined, never defects found.
 */
export interface Coverage {
  /** Files and manifests successfully examined. */
  evaluated: number;
}

export interface Headline {
  mayClaimClean: boolean;
  text: string;
}

const REASON_LABEL: Record<UnknownReason, string> = {
  'parse-failure': 'parse failure',
  'reachability-undetermined': 'reachability undetermined',
  'scanner-crash': 'scanner crash',
  'unreadable-index': 'unreadable index',
};

export function summarise(findings: readonly Finding[]): Summary {
  const unknownByReason: Partial<Record<UnknownReason, number>> = {};
  let decided = 0;
  let breaks = 0;
  let risky = 0;
  let unknown = 0;

  for (const f of findings) {
    if (f.verdict === 'UNKNOWN') {
      unknown++;
      const reason = f.unknownReason ?? 'scanner-crash';
      unknownByReason[reason] = (unknownByReason[reason] ?? 0) + 1;
      continue;
    }
    decided++;
    if (f.verdict === 'BREAKS') breaks++;
    else if (f.verdict === 'RISKY') risky++;
  }

  return { decided, breaks, risky, unknown, unknownByReason };
}

function unknownClause(s: Summary): string {
  const parts = (Object.keys(s.unknownByReason) as UnknownReason[])
    .map((r) => `${s.unknownByReason[r]} ${REASON_LABEL[r]}`)
    .join(', ');
  return `; ${s.unknown} I could not (${parts})`;
}

/**
 * The one place a clean claim can be made, and the one place it can be refused.
 *
 * A run that evaluated nothing is NOT clean. "no constructs across 0 files" is
 * a vacuous truth and is exactly what a mistyped path looks like - greenrot
 * shipped that defect and had to fix it after the fact.
 */
export function headline(findings: readonly Finding[], coverage: Coverage): Headline {
  const s = summarise(findings);

  if (coverage.evaluated === 0) {
    return { mayClaimClean: false, text: 'no files were analysed - is the path right?' };
  }

  const mayClaimClean = s.breaks === 0 && s.unknown === 0;
  const riskyClause = s.risky > 0 ? ` - ${s.risky} worth a look` : '';

  if (s.breaks > 0) {
    return {
      mayClaimClean: false,
      text:
        `${s.breaks} construct${s.breaks === 1 ? '' : 's'} that break${s.breaks === 1 ? 's' : ''} ` +
        `on Windows, across the ${coverage.evaluated} files I could evaluate${riskyClause}` +
        (s.unknown > 0 ? unknownClause(s) : ''),
    };
  }

  return {
    mayClaimClean,
    text:
      `no Windows-breaking constructs across the ${coverage.evaluated} files I could ` +
      `evaluate${riskyClause}` + (s.unknown > 0 ? unknownClause(s) : ''),
  };
}

/**
 * Exit codes, so CI inherits the ethic.
 *
 *   0  no BREAKS, nothing unevaluated
 *   1  BREAKS found
 *   2  could not vouch
 *
 * 1 outranks 2: a proven accusation is more actionable than an admission of
 * ignorance, and the UNKNOWNs still appear in the report body.
 */
export function exitCode(findings: readonly Finding[], coverage: Coverage): 0 | 1 | 2 {
  const s = summarise(findings);
  if (s.breaks > 0) return 1;
  if (s.unknown > 0 || coverage.evaluated === 0) return 2;
  return 0;
}
