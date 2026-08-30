import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanScripts } from '../../src/scan/npmscripts.ts';

const scan = (scripts: Record<string, string>) => scanScripts(scripts, 'package.json', () => 5);
const ids = (scripts: Record<string, string>) => scan(scripts).map((c) => c.check).sort();

/* ---------------------------------------------------------------- B8 ----- */

test('B8 flags an inline env prefix - cmd.exe has no such syntax', () => {
  assert.deepEqual(ids({ test: 'NODE_ENV=test jest' }), ['B8']);
});

test('B8 flags each of several env prefixes as one finding', () => {
  assert.deepEqual(ids({ test: 'A=1 B=2 jest' }), ['B8']);
});

test('B8 does not flag an equals sign inside a flag value', () => {
  assert.deepEqual(ids({ x: 'node --define=FOO=1 app.js' }), []);
});

/* ---------------------------------------------------------------- B9 ----- */

test('B9 flags rm -rf', () => {
  assert.deepEqual(ids({ clean: 'rm -rf dist' }), ['B9']);
});

test('B9 flags the POSIX file utilities that cmd.exe simply does not have', () => {
  for (const cmd of ['cp a b', 'mv a b', 'touch f', 'chmod +x f', 'ln -s a b', 'which node',
                     'cat f', 'sed -i s/a/b/ f', 'export FOO=1']) {
    assert.ok(ids({ x: cmd }).includes('B9'), cmd);
  }
});

test('B9 does not flag a word that merely starts with a POSIX command name', () => {
  assert.deepEqual(ids({ x: 'rimraf dist' }), []);
  assert.deepEqual(ids({ x: 'catalog-build' }), []);
});

test('B9 does not flag echo, cd or mkdir - cmd.exe has all three', () => {
  assert.deepEqual(ids({ a: 'echo hi', b: 'cd src', c: 'mkdir dist' }), []);
});

test('B9 flags mkdir -p specifically - the flag is the defect, not the command', () => {
  assert.deepEqual(ids({ x: 'mkdir -p dist/nested' }), ['B9']);
});

test('B9 sees a POSIX command in any position of a chain, not just the first', () => {
  assert.ok(ids({ x: 'npm run build && rm -rf tmp' }).includes('B9'));
});

/* --------------------------------------------------------------- B10 ----- */

test('B10 flags POSIX system paths and redirection to /dev/null', () => {
  assert.ok(ids({ x: 'node app.js 2>/dev/null' }).includes('B10'));
  assert.ok(ids({ x: 'cp -r . /tmp/build' }).includes('B10'));
});

test('B10 does not flag a relative path with forward slashes', () => {
  assert.deepEqual(ids({ x: 'node ./scripts/build.mjs' }), []);
  assert.deepEqual(ids({ x: 'jest test/unit' }), []);
});

test('B10 does not flag a relative directory that merely ends in a system-path name', () => {
  // ./scripts/dev is not /dev. This is the false-positive class the tool
  // exists to avoid: a relative path is only a POSIX system path if it is
  // absolute.
  assert.deepEqual(ids({ x: 'node ./scripts/dev' }), []);
  assert.deepEqual(ids({ x: 'tsc -p src/etc' }), []);
  assert.deepEqual(ids({ x: 'node build/opt' }), []);
});

test('B10 still flags the absolute forms, including a redirect', () => {
  assert.ok(ids({ x: 'node app.js 2>/dev/null' }).includes('B10'));
  assert.ok(ids({ x: 'cp x /usr/local/bin' }).includes('B10'));
  assert.ok(ids({ x: 'node --tmpdir /tmp' }).includes('B10'));
});

/* --------------------------------------------------------------- B11 ----- */

test('B11 flags command substitution - cmd.exe passes it through literally', () => {
  assert.ok(ids({ x: 'node -v $(cat .nvmrc)' }).includes('B11'));
  assert.ok(ids({ x: 'echo `date`' }).includes('B11'));
});

/* --------------------------------------------------------------- B12 ----- */

test('B12 flags single-quoted arguments as RISKY, not BREAKS', () => {
  const out = scan({ x: "node -e 'console.log(1)'" });
  const b12 = out.filter((c) => c.check === 'B12');
  assert.equal(b12.length, 1);
  assert.equal(b12[0]!.severityIfReachable, 'RISKY');
});

/* ------------------------------------------------- the no-op list -------- */

test('the no-op list holds: && and || are valid on cmd.exe and must not be flagged', () => {
  assert.deepEqual(ids({ ci: 'npm run build && npm test' }), []);
  assert.deepEqual(ids({ ci: 'npm test || npm run report' }), []);
});

test('the no-op list holds: a forward-slash path handed to node is normalised, not a defect', () => {
  assert.deepEqual(ids({ x: 'node ./scripts/build.mjs --out dist/bundle.js' }), []);
});

test('the no-op list holds: an ordinary tool invocation produces nothing', () => {
  assert.deepEqual(ids({
    build: 'tsc',
    test: 'node --test "test/**/*.test.ts"',
    lint: 'eslint src --max-warnings 0',
  }), []);
});

/* ------------------------------------------------------------ shape ------ */

test('every candidate points at the package.json line of its script', () => {
  const out = scanScripts({ clean: 'rm -rf dist' }, 'package.json', (name) =>
    name === 'clean' ? 12 : 1);
  assert.equal(out[0]!.file, 'package.json');
  assert.equal(out[0]!.line, 12);
});

test('the script name appears in the message so the finding is actionable', () => {
  assert.match(scan({ clean: 'rm -rf dist' })[0]!.message, /clean/);
});
