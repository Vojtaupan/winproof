import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarise, headline, exitCode } from '../../src/core/honesty.ts';
import type { Finding } from '../../src/core/verdict.ts';

const safe: Finding = {
  check: 'A1', file: 'a.ts', line: 1, message: 'ok', verdict: 'SAFE', safeReason: 'no-defect',
};
const breaks: Finding = {
  check: 'B8', file: 'package.json', line: 4, message: 'inline env prefix', verdict: 'BREAKS',
};
const risky: Finding = {
  check: 'C13', file: 'src/x.ts', line: 9, message: 'path concat', verdict: 'RISKY',
};
const unknownParse: Finding = {
  check: 'C14', file: 'src/y.ts', line: 1, message: 'could not parse', verdict: 'UNKNOWN',
  unknownReason: 'parse-failure',
};
const unknownReach: Finding = {
  check: 'B9', file: 'package.json', line: 7, message: 'rm -rf', verdict: 'UNKNOWN',
  unknownReason: 'reachability-undetermined',
};

test('the headline never claims clean while an UNKNOWN exists', () => {
  const h = headline([safe, unknownParse]);
  assert.equal(h.mayClaimClean, false);
  assert.match(h.text, /could not/);
});

test('the bounded headline names both counts, never just the good one', () => {
  const h = headline([safe, safe, unknownParse, unknownReach]);
  assert.match(h.text, /2/);
  assert.match(h.text, /2 I could not/);
  assert.match(h.text, /parse failure/);
  assert.match(h.text, /reachability undetermined/);
});

test('an empty run is not clean - it is what a mistyped path looks like', () => {
  const h = headline([]);
  assert.equal(h.mayClaimClean, false);
  assert.match(h.text, /no files were analysed/);
});

test('a fully evaluated run with no defects may claim clean, and says what it covered', () => {
  const h = headline([safe, safe, safe]);
  assert.equal(h.mayClaimClean, true);
  assert.match(h.text, /3/);
});

test('the gate can fail: a clean claim over a BREAKS finding is refused', () => {
  assert.equal(headline([breaks]).mayClaimClean, false);
});

test('RISKY alone does not block a clean claim, but is not silent either', () => {
  const h = headline([safe, risky]);
  assert.equal(h.mayClaimClean, true);
  assert.match(h.text, /1 worth a look|risky/i);
});

test('BREAKS outranks UNKNOWN in the exit code - an accusation beats an admission', () => {
  assert.equal(exitCode([breaks, unknownParse]), 1);
});

test('UNKNOWNs alone exit 2 - could not check is not success', () => {
  assert.equal(exitCode([safe, unknownParse]), 2);
});

test('an empty run exits 2, never 0', () => {
  assert.equal(exitCode([]), 2);
});

test('a fully proven, defect-free run exits 0', () => {
  assert.equal(exitCode([safe, risky]), 0);
});

test('summarise counts evaluated as the provably-decided ones only', () => {
  const s = summarise([safe, breaks, risky, unknownParse]);
  assert.equal(s.evaluated, 3);
  assert.equal(s.breaks, 1);
  assert.equal(s.risky, 1);
  assert.equal(s.unknown, 1);
  assert.equal(s.unknownByReason['parse-failure'], 1);
});
