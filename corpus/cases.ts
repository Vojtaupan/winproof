/**
 * The labelled corpus - ground truth for the false-positive gate.
 *
 * Three groups, and the third is the one that matters:
 *   1. real defects, which must be flagged
 *   2. correctly guarded or disclaimed POSIX-isms, which must NOT be
 *   3. the nasty middle - constructs that look guarded and are not, and
 *      manifests that disagree with their own CI
 *
 * The corpus carries the weight here because the author develops on Windows,
 * so his own repos are the least likely to hold these defects. Stated in the
 * design rather than discovered later.
 */

import type { CollectedRepo } from '../src/analyze.ts';
import type { CorpusCase } from '../src/gate/score.ts';

export type { CorpusCase };

const pkg = (obj: Record<string, unknown>) => {
  const raw = JSON.stringify(obj, null, 2);
  return { raw, parsed: obj };
};

const empty: CollectedRepo = {
  tracked: [{ path: 'package.json', mode: '100644' }],
  scripts: [],
  gitattributes: '* text=auto eol=lf\n',
  packageJson: pkg({ name: 'x', scripts: {} }),
  workflows: [{
    path: '.github/workflows/ci.yml',
    content: 'jobs:\n  t:\n    runs-on: windows-latest\n    steps:\n      - run: npm test\n',
  }],
};

const withScripts = (scripts: Record<string, string>, extra: Partial<CollectedRepo> = {}) => ({
  ...empty,
  packageJson: pkg({ name: 'x', scripts }),
  ...extra,
});

export const CASES: CorpusCase[] = [
  /* ------------------------------------------------- 1. real defects ----- */
  {
    name: 'env-prefix',
    why: 'cmd.exe has no inline env-var syntax and looks for a program by that literal name',
    repo: withScripts({ test: 'NODE_ENV=test jest' }),
    expectBreaks: ['B8'],
  },
  {
    name: 'rm-rf',
    why: 'cmd.exe has no rm',
    repo: withScripts({ clean: 'rm -rf dist' }),
    expectBreaks: ['B9'],
  },
  {
    name: 'dev-null-redirect',
    why: '/dev/null does not exist on Windows',
    repo: withScripts({ quiet: 'node a.js 2>/dev/null' }),
    expectBreaks: ['B10'],
  },
  {
    name: 'command-substitution',
    why: 'cmd.exe passes $(...) through literally instead of evaluating it',
    repo: withScripts({ v: 'node -v $(cat .nvmrc)' }),
    expectBreaks: ['B11'],
  },
  {
    name: 'reserved-device-name',
    why: 'a file named aux.md cannot be created on Windows',
    repo: { ...empty, tracked: [...empty.tracked, { path: 'docs/aux.md', mode: '100644' }] },
    expectBreaks: ['A2'],
  },
  {
    name: 'case-collision',
    why: 'a case-insensitive filesystem cannot hold both paths',
    repo: {
      ...empty,
      tracked: [...empty.tracked,
        { path: 'src/Util.ts', mode: '100644' }, { path: 'src/util.ts', mode: '100644' }],
    },
    expectBreaks: ['A1'],
  },
  {
    name: 'crlf-shebang',
    why: 'a carriage return in the shebang makes the kernel look for an interpreter named "sh\\r"',
    repo: {
      ...empty,
      tracked: [...empty.tracked, { path: 'scripts/b.sh', mode: '100755' }],
      scripts: [{ path: 'scripts/b.sh', mode: '100755', content: '#!/bin/sh\r\necho hi\r\n' }],
    },
    expectBreaks: ['A7'],
  },
  {
    name: 'windows-gate-cannot-fail',
    why: 'a Windows job with continue-on-error runs and cannot go red',
    repo: {
      ...empty,
      workflows: [{
        path: '.github/workflows/ci.yml',
        content:
          'jobs:\n  win:\n    runs-on: windows-latest\n    continue-on-error: true\n' +
          '    steps:\n      - run: npm test\n',
      }],
    },
    expectBreaks: ['D18'],
  },

  /* --------------------------------------- 2. must NOT be flagged -------- */
  {
    name: 'clean-repo',
    why: 'an ordinary cross-platform repo must produce nothing at all',
    repo: withScripts({ build: 'tsc', test: 'node --test', lint: 'eslint src' }),
    expectBreaks: [],
  },
  {
    name: 'platform-disclaimed',
    why: 'os: ["!win32"] is a documented boundary, not a defect - every finding suppresses',
    repo: withScripts(
      { clean: 'rm -rf dist', test: 'NODE_ENV=test jest' },
      { packageJson: pkg({ name: 'x', os: ['!win32'],
                           scripts: { clean: 'rm -rf dist', test: 'NODE_ENV=test jest' } }) }),
    expectBreaks: [],
  },
  {
    name: 'no-op-list',
    why: '&& and || are valid on cmd.exe; relative forward-slash paths are normalised by Node',
    repo: withScripts({
      ci: 'npm run build && npm test',
      alt: 'npm test || npm run report',
      x: 'node ./scripts/build.mjs --out dist/bundle.js',
    }),
    expectBreaks: [],
  },
  {
    name: 'rimraf-is-not-rm',
    why: 'a command that merely starts with a POSIX command name is not that command',
    repo: withScripts({ clean: 'rimraf dist', build: 'catalog-build' }),
    expectBreaks: [],
  },
  {
    name: 'relative-path-ending-in-system-name',
    why: './scripts/dev is not /dev - the false positive found during the build',
    repo: withScripts({ a: 'node ./scripts/dev', b: 'tsc -p src/etc', c: 'node build/opt' }),
    expectBreaks: [],
  },
  {
    name: 'lf-script-with-gitattributes',
    why: 'an LF script in a repo that pins line endings is correct, not risky',
    repo: {
      ...empty,
      tracked: [...empty.tracked, { path: 'scripts/b.sh', mode: '100755' }],
      scripts: [{ path: 'scripts/b.sh', mode: '100755', content: '#!/bin/sh\necho hi\n' }],
      gitattributes: '* text=auto eol=lf\n',
    },
    expectBreaks: [],
  },

  /* ------------------------------------------- 3. the nasty middle ------- */
  {
    name: 'manifest-claims-windows-but-ci-does-not',
    why:
      'os includes win32 while CI never runs Windows - a naive tool reads the CI as the claim ' +
      'and suppresses; the manifest is the contract, so the defect counts and D17 fires too',
    repo: {
      ...withScripts({ clean: 'rm -rf dist' }),
      packageJson: pkg({ name: 'x', os: ['win32', 'linux'], scripts: { clean: 'rm -rf dist' } }),
      workflows: [{
        path: '.github/workflows/ci.yml',
        content: 'jobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n',
      }],
    },
    expectBreaks: ['B9'],
    expectRisky: ['D17'],
  },
  {
    name: 'strict-mode-demotes-non-lifecycle',
    why:
      'under --strict-reachability a non-lifecycle script is UNKNOWN, never BREAKS: we cannot ' +
      'prove a Windows user runs it',
    repo: withScripts({ nuke: 'rm -rf dist' }),
    strict: true,
    expectBreaks: [],
  },
  {
    name: 'lifecycle-still-proven-under-strict',
    why: 'strict mode must not become a blanket amnesty - npm itself runs postinstall',
    repo: withScripts({ postinstall: 'rm -rf cache' }),
    strict: true,
    expectBreaks: ['B9'],
  },
];
