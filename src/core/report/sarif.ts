/**
 * SARIF 2.1.0, so GitHub code scanning renders findings inline on a PR.
 *
 * This is how a tool like this reaches teams rather than individuals: the
 * finding appears on the line, in the review, without anyone installing
 * anything.
 */

import type { Finding } from '../verdict.ts';

type Level = 'error' | 'warning' | 'note';

/**
 * Only BREAKS is an error. RISKY is a warning and UNKNOWN a note - "could not
 * check" stays visible on the PR rather than being silently dropped, which is
 * the honesty gate carried into the code-scanning surface.
 *
 * SAFE produces no result at all: we do not ship non-findings.
 */
function levelFor(f: Finding): Level | null {
  switch (f.verdict) {
    case 'BREAKS': return 'error';
    case 'RISKY': return 'warning';
    case 'UNKNOWN': return 'note';
    case 'SAFE': return null;
  }
}

export function renderSarif(findings: readonly Finding[]): string {
  const results = [];

  for (const f of findings) {
    const level = levelFor(f);
    if (level === null) continue;

    results.push({
      ruleId: f.check,
      level,
      message: { text: f.message },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: f.file },
            region: { startLine: Math.max(1, f.line) },
          },
        },
      ],
    });
  }

  return JSON.stringify(
    {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: 'winproof',
              informationUri: 'https://github.com/Vojtaupan/winproof',
              rules: [...new Set(findings.map((f) => f.check))].map((id) => ({ id })),
            },
          },
          results,
        },
      ],
    },
    null,
    2,
  );
}
