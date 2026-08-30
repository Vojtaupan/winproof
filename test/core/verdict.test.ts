import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, type Candidate } from '../../src/core/verdict.ts';

const candidate: Candidate = {
  check: 'B8',
  file: 'package.json',
  line: 4,
  message: 'inline env prefix `NODE_ENV=test` has no cmd.exe equivalent',
  severityIfReachable: 'BREAKS',
};

test('unproven reachability is UNKNOWN, never an accusation', () => {
  const f = decide(candidate, { kind: 'undetermined' });
  assert.equal(f.verdict, 'UNKNOWN');
  assert.equal(f.unknownReason, 'reachability-undetermined');
});

test('a suppressed candidate is SAFE and records why it was not counted', () => {
  const f = decide(candidate, { kind: 'suppressed', reason: 'platform-guarded' });
  assert.equal(f.verdict, 'SAFE');
  assert.equal(f.safeReason, 'platform-guarded');
});

test('proven reachability promotes to the candidate severity', () => {
  assert.equal(decide(candidate, { kind: 'reachable' }).verdict, 'BREAKS');
});

test('a RISKY candidate never becomes BREAKS just because it is reachable', () => {
  const risky: Candidate = { ...candidate, severityIfReachable: 'RISKY' };
  assert.equal(decide(risky, { kind: 'reachable' }).verdict, 'RISKY');
});

test('every finding carries path and line - a finding a human cannot verify is a bug', () => {
  const f = decide(candidate, { kind: 'reachable' });
  assert.equal(f.file, 'package.json');
  assert.equal(f.line, 4);
  assert.ok(f.message.length > 0);
});

test('a decided finding never carries a reason belonging to another verdict', () => {
  const reachable = decide(candidate, { kind: 'reachable' });
  assert.equal(reachable.safeReason, undefined);
  assert.equal(reachable.unknownReason, undefined);

  const suppressed = decide(candidate, { kind: 'suppressed', reason: 'platform-disclaimed' });
  assert.equal(suppressed.unknownReason, undefined);
});
