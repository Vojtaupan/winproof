import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanPaths, ROOT_BUDGET, MAX_WINDOWS_PATH } from '../../src/scan/git.ts';
import type { TrackedFile } from '../../src/scan/git.ts';

const f = (path: string, mode = '100644'): TrackedFile => ({ path, mode });
const checks = (files: TrackedFile[], id: string) =>
  scanPaths(files).filter((c) => c.check === id);

test('A1 flags two paths differing only in case - the checkout itself breaks', () => {
  const out = checks([f('src/Util.ts'), f('src/util.ts')], 'A1');
  assert.equal(out.length, 1);
  assert.match(out[0]!.message, /src\/util\.ts/i);
});

test('A1 reports one candidate per collision group, not one per file', () => {
  const out = checks([f('a/X.md'), f('a/x.md'), f('a/X.MD')], 'A1');
  assert.equal(out.length, 1);
});

test('A1 does not flag paths that differ by more than case', () => {
  assert.equal(checks([f('src/util.ts'), f('src/utils.ts')], 'A1').length, 0);
});

test('A2 flags a reserved basename even with an extension', () => {
  assert.equal(checks([f('docs/aux.md')], 'A2').length, 1);
});

test('A2 flags every reserved device name, case-insensitively', () => {
  for (const name of ['CON', 'prn', 'AUX', 'nul', 'COM1', 'lpt9']) {
    assert.equal(checks([f(`x/${name}.txt`)], 'A2').length, 1, name);
  }
});

test('A2 does not flag a name that merely contains a reserved word', () => {
  assert.equal(checks([f('src/console.ts'), f('src/aux-helper.ts'), f('lib/common.js')], 'A2')
    .length, 0);
});

test('A2 does not flag COM0 or LPT0 - those are not reserved', () => {
  assert.equal(checks([f('x/com0.txt'), f('x/lpt0.txt')], 'A2').length, 0);
});

test('A3 flags illegal characters in a tracked path', () => {
  assert.equal(checks([f('docs/what?.md')], 'A3').length, 1);
  assert.equal(checks([f('a/b:c.txt')], 'A3').length, 1);
  assert.equal(checks([f('a/pipe|d.txt')], 'A3').length, 1);
});

test('A3 does not flag a forward slash - that is a path separator, not a defect', () => {
  assert.equal(checks([f('deeply/nested/but/fine.md')], 'A3').length, 0);
});

test('A4 flags a trailing dot or space in any segment', () => {
  assert.equal(checks([f('src/weird./x.ts')], 'A4').length, 1);
  assert.equal(checks([f('src/trailing /x.ts')], 'A4').length, 1);
  assert.equal(checks([f('docs/note.')], 'A4').length, 1);
});

test('A4 does not flag an interior space - Windows only strips trailing ones', () => {
  assert.equal(checks([f('src/my file.ts')], 'A4').length, 0);
});

test('A4 does not flag an ordinary dotted filename', () => {
  assert.equal(checks([f('src/file.test.ts'), f('.gitignore')], 'A4').length, 0);
});

test('A5 flags a path that cannot survive a realistic checkout root', () => {
  const long = 'a/'.repeat(Math.ceil((MAX_WINDOWS_PATH - ROOT_BUDGET) / 2) + 5) + 'f.ts';
  assert.equal(checks([f(long)], 'A5').length, 1);
});

test('A5 does not flag an ordinary path', () => {
  assert.equal(checks([f('src/core/report/human.ts')], 'A5').length, 0);
});

test('A6 flags a symlink', () => {
  assert.equal(checks([f('bin/x', '120000')], 'A6').length, 1);
});

test('A6 does not flag an ordinary executable', () => {
  assert.equal(checks([f('scripts/run.sh', '100755')], 'A6').length, 0);
});

test('every candidate carries a check id, a path and a 1-indexed line', () => {
  for (const c of scanPaths([f('docs/aux.md'), f('bin/x', '120000')])) {
    assert.match(c.check, /^A[1-6]$/);
    assert.ok(c.file.length > 0);
    assert.ok(c.line >= 1);
    assert.ok(c.message.length > 0);
  }
});

test('a clean repo produces no candidates at all', () => {
  assert.deepEqual(scanPaths([f('src/index.ts'), f('README.md'), f('test/a.test.ts')]), []);
});
