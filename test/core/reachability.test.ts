import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forNpmScript, forCheckout, forGuardedConstruct, LIFECYCLE } from '../../src/core/reachability.ts';
import type { PlatformClaim } from '../../src/core/claim.ts';

const claims: PlatformClaim = { claimsWindows: true, evidence: 'ecosystem-default' };
const disclaims: PlatformClaim = { claimsWindows: false, evidence: 'os-field-excludes-win32' };

test('a disclaimed platform suppresses every finding', () => {
  const r = forNpmScript('test', { claim: disclaims, strict: false });
  assert.deepEqual(r, { kind: 'suppressed', reason: 'platform-disclaimed' });
});

test('any script a Windows user can npm-run is reachable', () => {
  assert.equal(forNpmScript('lint', { claim: claims, strict: false }).kind, 'reachable');
});

test('strict mode proves only lifecycle scripts and demotes the rest to UNKNOWN', () => {
  const ctx = { claim: claims, strict: true };
  assert.equal(forNpmScript('test', ctx).kind, 'reachable');
  assert.equal(forNpmScript('lint', ctx).kind, 'undetermined');
});

test('the lifecycle set is exactly what npm runs or a user types', () => {
  for (const name of ['test', 'build', 'start', 'prepare', 'prepublishOnly', 'postinstall']) {
    assert.equal(LIFECYCLE.has(name), true, name);
  }
  assert.equal(LIFECYCLE.has('lint'), false);
});

test('checkout-level defects are reachable on claim alone - they break the clone itself', () => {
  assert.equal(forCheckout({ claim: claims, strict: false }).kind, 'reachable');
  assert.equal(forCheckout({ claim: claims, strict: true }).kind, 'reachable');
});

test('a disclaimed repo suppresses checkout defects too', () => {
  assert.equal(forCheckout({ claim: disclaims, strict: false }).kind, 'suppressed');
});

test('a construct excluded by a platform guard is SAFE, not an accusation', () => {
  const r = forGuardedConstruct(true, { claim: claims, strict: false });
  assert.deepEqual(r, { kind: 'suppressed', reason: 'platform-guarded' });
});

test('an unguarded construct in a claiming repo is reachable', () => {
  assert.equal(forGuardedConstruct(false, { claim: claims, strict: false }).kind, 'reachable');
});
