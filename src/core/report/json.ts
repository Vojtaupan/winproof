/**
 * The JSON report.
 *
 * `mayClaimClean` is a boolean rather than prose so a consumer cannot
 * accidentally read a bounded headline as an all-clear.
 */

import type { Finding } from '../verdict.ts';
import { headline, summarise, type Coverage } from '../honesty.ts';

export function renderJson(findings: readonly Finding[], coverage: Coverage): string {
  const h = headline(findings, coverage);
  return JSON.stringify(
    {
      tool: 'winproof',
      mayClaimClean: h.mayClaimClean,
      headline: h.text,
      summary: summarise(findings),
      coverage,
      // Insertion order is preserved so two runs of the same commit diff cleanly.
      findings,
    },
    null,
    2,
  );
}
