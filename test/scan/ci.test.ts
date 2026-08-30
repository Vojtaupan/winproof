import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanWorkflows, checkWindowsCoverage } from '../../src/scan/ci.ts';
import type { PlatformClaim } from '../../src/core/claim.ts';

const wf = (content: string, path = '.github/workflows/ci.yml') => [{ path, content }];

const SIMPLE = `
name: ci
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: npm test
`;

const MATRIX = `
name: ci
on: [push]
jobs:
  test:
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
        node: [20, 22]
    runs-on: \${{ matrix.os }}
    steps:
      - run: npm test
`;

const WINDOWS_CANNOT_FAIL = `
name: ci
on: [push]
jobs:
  linux:
    runs-on: ubuntu-latest
    steps:
      - run: npm test
  windows:
    runs-on: windows-latest
    continue-on-error: true
    steps:
      - run: npm test
`;

test('a plain runs-on scalar is collected', () => {
  assert.deepEqual(scanWorkflows(wf(SIMPLE)).runsOn, ['ubuntu-latest']);
});

test('a matrix runs-on is resolved to its images - most real repos look like this', () => {
  const out = scanWorkflows(wf(MATRIX));
  assert.deepEqual(out.runsOn.sort(), ['ubuntu-latest', 'windows-latest']);
});

test('a matrix expansion does not leak the node versions into runs-on', () => {
  assert.equal(scanWorkflows(wf(MATRIX)).runsOn.includes('20'), false);
});

test('D18 flags a Windows job that carries continue-on-error: true', () => {
  const out = scanWorkflows(wf(WINDOWS_CANNOT_FAIL));
  const d18 = out.candidates.filter((c) => c.check === 'D18');
  assert.equal(d18.length, 1);
  assert.match(d18[0]!.message, /windows/i);
  assert.ok(d18[0]!.line > 1);
});

test('D18 does not flag continue-on-error on a non-Windows job', () => {
  const content = `
jobs:
  flaky:
    runs-on: ubuntu-latest
    continue-on-error: true
    steps:
      - run: npm test
`;
  assert.equal(scanWorkflows(wf(content)).candidates.filter((c) => c.check === 'D18').length, 0);
});

test('D18 does not fire on a healthy Windows job', () => {
  const content = `
jobs:
  win:
    runs-on: windows-latest
    steps:
      - run: npm test
`;
  assert.equal(scanWorkflows(wf(content)).candidates.filter((c) => c.check === 'D18').length, 0);
});

test('a file with no jobs key is a parse failure, never a silent pass', () => {
  const out = scanWorkflows(wf('name: not-a-workflow\n'));
  assert.equal(out.unparseable.length, 1);
});

/* ------------------------------------------------------------- D17 ------- */

const claims: PlatformClaim = { claimsWindows: true, evidence: 'ecosystem-default' };
const disclaims: PlatformClaim = { claimsWindows: false, evidence: 'os-field-excludes-win32' };

test('D17 fires when a repo claims Windows support and no job runs a Windows image', () => {
  const c = checkWindowsCoverage(['ubuntu-latest', 'macos-latest'], claims, '.github/workflows/ci.yml');
  assert.equal(c?.check, 'D17');
  assert.match(c!.message, /never/i);
});

test('D17 does not fire when a Windows image is in the matrix', () => {
  assert.equal(checkWindowsCoverage(['ubuntu-latest', 'windows-latest'], claims, 'x'), null);
});

test('D17 does not fire on a repo that disclaims Windows', () => {
  assert.equal(checkWindowsCoverage(['ubuntu-latest'], disclaims, 'x'), null);
});

test('D17 does not fire when there is no CI at all - absence of CI is not a Windows claim', () => {
  assert.equal(checkWindowsCoverage([], claims, null), null);
});
