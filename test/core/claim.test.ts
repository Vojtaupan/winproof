import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectClaim } from '../../src/core/claim.ts';

test('an os field excluding win32 disclaims Windows', () => {
  const c = detectClaim({ pkg: { os: ['darwin', 'linux'] }, workflowRunsOn: [] });
  assert.equal(c.claimsWindows, false);
  assert.equal(c.evidence, 'os-field-excludes-win32');
});

test('a negated os entry excluding win32 also disclaims', () => {
  const c = detectClaim({ pkg: { os: ['!win32'] }, workflowRunsOn: [] });
  assert.equal(c.claimsWindows, false);
  assert.equal(c.evidence, 'os-field-excludes-win32');
});

test('an os field that includes win32 is a claim, not a disclaimer', () => {
  const c = detectClaim({ pkg: { os: ['win32', 'linux'] }, workflowRunsOn: [] });
  assert.equal(c.claimsWindows, true);
});

test('a windows CI job is the strongest claim of support', () => {
  const c = detectClaim({ pkg: {}, workflowRunsOn: ['ubuntu-latest', 'windows-latest'] });
  assert.equal(c.claimsWindows, true);
  assert.equal(c.evidence, 'windows-ci-job');
});

test('windows-2022 and self-hosted windows images count as windows images', () => {
  assert.equal(detectClaim({ pkg: {}, workflowRunsOn: ['windows-2022'] }).evidence,
    'windows-ci-job');
});

test('silence means cross-platform - that is the npm ecosystem default', () => {
  const c = detectClaim({ pkg: {}, workflowRunsOn: [] });
  assert.equal(c.claimsWindows, true);
  assert.equal(c.evidence, 'ecosystem-default');
});

test('an os disclaimer outranks a windows CI job - the manifest is the contract', () => {
  const c = detectClaim({ pkg: { os: ['!win32'] }, workflowRunsOn: ['windows-latest'] });
  assert.equal(c.claimsWindows, false);
});

test('a missing package.json is still the ecosystem default, not an UNKNOWN', () => {
  const c = detectClaim({ workflowRunsOn: [] });
  assert.equal(c.claimsWindows, true);
  assert.equal(c.evidence, 'ecosystem-default');
});
