import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreCorpus } from '../../src/gate/score.ts';
import { CASES, type CorpusCase } from '../../corpus/cases.ts';

test('the corpus passes: zero false BREAKS', () => {
  const r = scoreCorpus(CASES);
  assert.equal(r.totalFalsePositives, 0,
    `false positives: ${JSON.stringify(r.cases.filter((c) => c.falsePositives.length > 0))}`);
  assert.equal(r.passed, true);
});

test('the corpus actually exercises the tool - it is not passing by finding nothing', () => {
  const r = scoreCorpus(CASES);
  assert.ok(r.totalBreaks >= 8, `expected real BREAKS across the corpus, got ${r.totalBreaks}`);
});

test('every labelled BREAKS is actually produced - no silently missed expectations', () => {
  assert.equal(scoreCorpus(CASES).totalMissed, 0);
});

/**
 * Check 18 applied to ourselves: a gate that cannot go red is not a gate. This
 * test exists so the publish gate is demonstrably able to fail.
 */
test('the gate goes red when a real BREAKS is not licensed by its case', () => {
  const sabotaged: CorpusCase[] = CASES.map((c) =>
    c.name === 'rm-rf' ? { ...c, expectBreaks: [] } : c);

  const r = scoreCorpus(sabotaged);
  assert.equal(r.passed, false);
  assert.equal(r.totalFalsePositives, 1);
  assert.equal(r.falsePositiveRate > 0, true);
  assert.equal(r.cases.find((c) => c.name === 'rm-rf')?.falsePositives[0]?.check, 'B9');
});

test('a missed expectation is recorded but does not block release', () => {
  const withPhantom: CorpusCase[] = CASES.map((c) =>
    c.name === 'clean-repo' ? { ...c, expectBreaks: ['B99'] } : c);

  const r = scoreCorpus(withPhantom);
  assert.equal(r.totalMissed, 1);
  assert.equal(r.passed, true);
});

test('the false-positive rate is a real ratio, not a hardcoded zero', () => {
  const allSabotaged: CorpusCase[] = CASES.map((c) => ({ ...c, expectBreaks: [] }));
  const r = scoreCorpus(allSabotaged);
  assert.equal(r.falsePositiveRate, 1);
});
