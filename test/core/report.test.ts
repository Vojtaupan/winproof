import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderHuman } from '../../src/core/report/human.ts';
import { renderJson } from '../../src/core/report/json.ts';
import { renderSarif } from '../../src/core/report/sarif.ts';
import type { Finding } from '../../src/core/verdict.ts';

const cov = (evaluated: number) => ({ evaluated });

const breaks: Finding = {
  check: 'B8', file: 'package.json', line: 4,
  message: 'script "test": sets an environment variable inline', verdict: 'BREAKS',
};
const risky: Finding = {
  check: 'A6', file: 'bin/x', line: 1, message: 'symlink', verdict: 'RISKY',
};
const safe: Finding = {
  check: 'B9', file: 'package.json', line: 9, message: 'rm -rf', verdict: 'SAFE',
  safeReason: 'platform-guarded',
};
const unknown: Finding = {
  check: 'C13', file: 'src/a.ts', line: 2, message: 'unparseable', verdict: 'UNKNOWN',
  unknownReason: 'parse-failure',
};

/* --------------------------------------------------------------- human --- */

test('a defect is rendered with path:line and its check id', () => {
  const out = renderHuman([breaks], cov(9), { color: false, explain: false });
  assert.match(out, /package\.json:4/);
  assert.match(out, /B8/);
});

test('the headline never claims clean while an unknown exists', () => {
  const out = renderHuman([safe, unknown], cov(9), { color: false, explain: false });
  assert.match(out, /could not/);
  assert.doesNotMatch(out, /^no Windows-breaking constructs among the 1 I could evaluate$/m);
});

test('SAFE findings are hidden by default - only what needs attention is listed', () => {
  const out = renderHuman([safe], cov(9), { color: false, explain: false });
  assert.doesNotMatch(out, /platform-guarded/);
});

test('--explain shows what was suppressed and why, which is how trust is earned', () => {
  const out = renderHuman([safe], cov(9), { color: false, explain: true });
  assert.match(out, /platform-guarded/);
  assert.match(out, /package\.json:9/);
});

test('color codes are absent when color is off', () => {
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(renderHuman([breaks], cov(9), { color: false, explain: false }), /\[/);
});

test('an empty run says so rather than congratulating the user', () => {
  const out = renderHuman([], cov(0), { color: false, explain: false });
  assert.match(out, /no files were analysed/);
});

/* ---------------------------------------------------------------- json --- */

test('json carries the clean claim as a boolean, not prose', () => {
  const parsed = JSON.parse(renderJson([safe], cov(9)));
  assert.equal(parsed.mayClaimClean, true);
  assert.equal(typeof parsed.headline, 'string');
});

test('json refuses the clean claim when an unknown is present', () => {
  assert.equal(JSON.parse(renderJson([safe, unknown], cov(9))).mayClaimClean, false);
});

test('json is stable enough to diff - findings keep insertion order', () => {
  const parsed = JSON.parse(renderJson([breaks, risky, safe], cov(9)));
  assert.deepEqual(parsed.findings.map((f: Finding) => f.check), ['B8', 'A6', 'B9']);
});

/* --------------------------------------------------------------- sarif --- */

test('emits SARIF 2.1.0 with a result anchored at path:line', () => {
  const s = JSON.parse(renderSarif([breaks]));
  assert.equal(s.version, '2.1.0');
  const loc = s.runs[0].results[0].locations[0].physicalLocation;
  assert.equal(loc.artifactLocation.uri, 'package.json');
  assert.equal(loc.region.startLine, 4);
});

test('RISKY is a warning and only BREAKS is an error', () => {
  const s = JSON.parse(renderSarif([breaks, risky]));
  const bySeverity = Object.fromEntries(
    s.runs[0].results.map((r: { ruleId: string; level: string }) => [r.ruleId, r.level]));
  assert.equal(bySeverity['B8'], 'error');
  assert.equal(bySeverity['A6'], 'warning');
});

test('SAFE produces no SARIF result - we do not ship non-findings to code scanning', () => {
  assert.equal(JSON.parse(renderSarif([safe])).runs[0].results.length, 0);
});

test('UNKNOWN appears as a note, so "could not check" is visible on the PR too', () => {
  const s = JSON.parse(renderSarif([unknown]));
  assert.equal(s.runs[0].results.length, 1);
  assert.equal(s.runs[0].results[0].level, 'note');
});
