import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanLineEndings } from '../../src/scan/git.ts';
import type { TrackedContent } from '../../src/scan/git.ts';

const sh = (content: string, path = 'scripts/build.sh'): TrackedContent =>
  ({ path, mode: '100755', content });

const NORMALISING = '* text=auto eol=lf\n';

test('A7 flags a shebanged file committed with CRLF', () => {
  const out = scanLineEndings([sh('#!/bin/sh\r\necho hi\r\n')], null);
  const a7 = out.filter((c) => c.check === 'A7');
  assert.equal(a7.length, 1);
  assert.equal(a7[0]!.severityIfReachable, 'BREAKS');
  assert.match(a7[0]!.message, /shebang|carriage return|\\r/i);
});

test('A7 does not flag an LF shell script in a repo that normalises', () => {
  assert.deepEqual(scanLineEndings([sh('#!/bin/sh\necho hi\n')], NORMALISING), []);
});

test('A7 flags an LF shell script with no normalisation as RISKY, not BREAKS', () => {
  const out = scanLineEndings([sh('#!/bin/sh\necho hi\n')], null);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.severityIfReachable, 'RISKY');
  assert.match(out[0]!.message, /autocrlf|checkout/i);
});

test('a per-extension eol=lf rule normalises just as well as a global one', () => {
  assert.deepEqual(scanLineEndings([sh('#!/bin/sh\necho hi\n')], '*.sh text eol=lf\n'), []);
});

test('a -text rule also protects - it disables conversion entirely', () => {
  assert.deepEqual(scanLineEndings([sh('#!/bin/sh\necho hi\n')], '*.sh -text\n'), []);
});

test('a CRLF shebang is flagged even when gitattributes normalises - it is already committed', () => {
  const out = scanLineEndings([sh('#!/bin/sh\r\necho hi\r\n')], NORMALISING);
  assert.equal(out.filter((c) => c.check === 'A7').length, 1);
});

test('an extensionless file with a shebang counts as a script', () => {
  const out = scanLineEndings([sh('#!/usr/bin/env node\r\nconsole.log(1)\r\n', 'bin/cli')], null);
  assert.equal(out.filter((c) => c.check === 'A7').length, 1);
});

test('a CRLF file that is not a script is not flagged - this check is about shebangs', () => {
  assert.deepEqual(
    scanLineEndings([{ path: 'README.md', mode: '100644', content: 'hi\r\nthere\r\n' }], null), []);
});

test('the finding points at the line the carriage return is actually on', () => {
  const out = scanLineEndings([sh('#!/bin/sh\nset -e\r\necho hi\n')], NORMALISING);
  assert.equal(out[0]!.line, 2);
});
