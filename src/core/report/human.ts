/**
 * The human report.
 *
 * Every reporter routes through headline(). No reporter may print a clean
 * claim the honesty gate refused - that rule is what the gate is for.
 */

import type { Finding } from '../verdict.ts';
import { headline, summarise, type Coverage } from '../honesty.ts';

export interface HumanOptions {
  color: boolean;
  /** Show SAFE findings and why each was suppressed. */
  explain: boolean;
}

const ANSI = {
  reset: '[0m',
  bold: '[1m',
  dim: '[2m',
  red: '[31m',
  yellow: '[33m',
  blue: '[34m',
};

const LABEL: Record<string, string> = {
  BREAKS: 'breaks',
  RISKY: 'risky ',
  UNKNOWN: 'unknown',
  SAFE: 'safe  ',
};

function paint(text: string, code: string, color: boolean): string {
  return color ? `${code}${text}${ANSI.reset}` : text;
}

function colorFor(verdict: string): string {
  if (verdict === 'BREAKS') return ANSI.red;
  if (verdict === 'RISKY') return ANSI.yellow;
  if (verdict === 'UNKNOWN') return ANSI.blue;
  return ANSI.dim;
}

function line(f: Finding, o: HumanOptions): string {
  const tag = paint(LABEL[f.verdict] ?? f.verdict, colorFor(f.verdict), o.color);
  const where = paint(`${f.file}:${f.line}`, ANSI.bold, o.color);
  const reason = f.safeReason ?? f.unknownReason;
  const suffix = reason ? paint(` [${reason}]`, ANSI.dim, o.color) : '';
  return `  ${tag}  ${where}  ${f.check}  ${f.message}${suffix}`;
}

export function renderHuman(
  findings: readonly Finding[],
  coverage: Coverage,
  o: HumanOptions,
): string {
  const h = headline(findings, coverage);
  const s = summarise(findings);
  const out: string[] = [];

  // Only what needs attention. REAL-equivalent (SAFE) findings stay hidden
  // unless asked for: a report that lists everything it looked at is a report
  // nobody reads.
  const attention = findings.filter((f) => f.verdict === 'BREAKS' || f.verdict === 'RISKY');
  const unknowns = findings.filter((f) => f.verdict === 'UNKNOWN');
  const suppressed = findings.filter((f) => f.verdict === 'SAFE');

  if (attention.length > 0) {
    out.push('');
    for (const f of attention) out.push(line(f, o));
  }

  if (unknowns.length > 0) {
    out.push('', paint('  could not vouch for:', ANSI.bold, o.color));
    for (const f of unknowns) out.push(line(f, o));
  }

  if (o.explain && suppressed.length > 0) {
    out.push('', paint('  seen and not counted:', ANSI.bold, o.color));
    for (const f of suppressed) out.push(line(f, o));
  }

  out.push('');
  out.push(paint(h.text, h.mayClaimClean ? ANSI.dim : ANSI.bold, o.color));

  if (s.breaks === 0 && s.risky === 0 && s.unknown === 0 && coverage.evaluated > 0 && !o.explain) {
    out.push(paint('  (run with --explain to see what was checked and suppressed)', ANSI.dim,
      o.color));
  }

  out.push('');
  return out.join('\n');
}
