/**
 * The git-metadata scanner: checks A1-A6.
 *
 * This layer needs nothing but the index - no parser, no language support, no
 * dependencies - so it works on any repo in any language from day one. Every
 * defect here breaks `git clone` itself, before a single script runs.
 */

import type { Candidate } from '../core/verdict.ts';

export interface TrackedFile {
  /** Repo-relative, POSIX-separated, as git reports it. */
  path: string;
  /** Git mode: 100644, 100755, 120000 (symlink), 160000 (submodule). */
  mode: string;
}

/** Windows' classic MAX_PATH. Long-path support exists but is off by default. */
export const MAX_WINDOWS_PATH = 260;

/**
 * Reserved for the checkout root a user actually clones into. `C:\Users\
 * <name>\Documents\<repo>\` is comfortably this long, and the budget is what
 * turns "long path" into "will not check out".
 */
export const ROOT_BUDGET = 60;

const RESERVED_DEVICE_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

// Characters Win32 refuses in a filename. The forward slash is absent on
// purpose: it is the path separator here, not a defect.
const ILLEGAL_CHARS = /[:*?"<>|]/;
// eslint-disable-next-line no-control-regex -- control characters are the point
const CONTROL_CHARS = /[\u0000-\u001f]/;

function segments(path: string): string[] {
  return path.split('/').filter((s) => s.length > 0);
}

function basenameStem(segment: string): string {
  const dot = segment.indexOf('.');
  return (dot === -1 ? segment : segment.slice(0, dot)).toLowerCase();
}

/**
 * A1 - two tracked paths differing only in case.
 *
 * On a case-insensitive filesystem git cannot materialise both, so the working
 * tree comes out wrong or the checkout fails outright. One candidate per
 * collision group, not one per file: the group is the defect.
 */
function caseCollisions(files: readonly TrackedFile[]): Candidate[] {
  const groups = new Map<string, string[]>();
  for (const f of files) {
    const key = f.path.toLowerCase();
    const bucket = groups.get(key);
    if (bucket) bucket.push(f.path);
    else groups.set(key, [f.path]);
  }

  const out: Candidate[] = [];
  for (const paths of groups.values()) {
    if (paths.length < 2) continue;
    const sorted = [...paths].sort();
    out.push({
      check: 'A1',
      file: sorted[0]!,
      line: 1,
      message:
        `${paths.length} tracked paths differ only in case (${sorted.join(', ')}) - ` +
        `a case-insensitive filesystem cannot hold them both`,
      severityIfReachable: 'BREAKS',
    });
  }
  return out;
}

function perPathChecks(f: TrackedFile): Candidate[] {
  const out: Candidate[] = [];
  const segs = segments(f.path);

  for (const seg of segs) {
    if (RESERVED_DEVICE_NAMES.has(basenameStem(seg))) {
      out.push({
        check: 'A2',
        file: f.path,
        line: 1,
        message:
          `"${seg}" uses the reserved Windows device name "${basenameStem(seg).toUpperCase()}" - ` +
          `the file cannot be created, with or without an extension`,
        severityIfReachable: 'BREAKS',
      });
      break;
    }
  }

  for (const seg of segs) {
    if (ILLEGAL_CHARS.test(seg) || CONTROL_CHARS.test(seg)) {
      out.push({
        check: 'A3',
        file: f.path,
        line: 1,
        message: `"${seg}" contains a character Win32 refuses in a filename (one of : * ? " < > |)`,
        severityIfReachable: 'BREAKS',
      });
      break;
    }
  }

  for (const seg of segs) {
    if (seg.endsWith('.') || seg.endsWith(' ')) {
      out.push({
        check: 'A4',
        file: f.path,
        line: 1,
        message:
          `"${seg}" ends in a dot or space - Windows silently strips it, so the checked-out ` +
          `name will not match the tracked one`,
        severityIfReachable: 'BREAKS',
      });
      break;
    }
  }

  if (f.path.length > MAX_WINDOWS_PATH - ROOT_BUDGET) {
    out.push({
      check: 'A5',
      file: f.path,
      line: 1,
      message:
        `path is ${f.path.length} characters; with a ${ROOT_BUDGET}-character checkout root that ` +
        `exceeds the ${MAX_WINDOWS_PATH}-character MAX_PATH limit, which is still the default`,
      severityIfReachable: 'BREAKS',
    });
  }

  if (f.mode === '120000') {
    out.push({
      check: 'A6',
      file: f.path,
      line: 1,
      message:
        `symlink - creating one on Windows needs Developer Mode or an elevated shell, so the ` +
        `checkout degrades to a text file containing the target path`,
      severityIfReachable: 'RISKY',
    });
  }

  return out;
}

/**
 * Checks A1-A6. Pure: takes the index, returns candidates. Reachability is
 * applied by the caller, because whether these count depends on whether the
 * repo claims Windows support at all.
 */
export function scanPaths(files: readonly TrackedFile[]): Candidate[] {
  const out: Candidate[] = caseCollisions(files);
  for (const f of files) out.push(...perPathChecks(f));
  return out;
}

/* ------------------------------------------------------------------------- *
 * A7 - line endings.
 *
 * The check with a real scar behind it. A `\r` at the end of a shebang line
 * makes the kernel look for an interpreter literally named "sh\r", and the
 * error names something else entirely - so the defect reads as a missing
 * interpreter, a broken PATH, anything but the true cause. On this operation a
 * CRLF shell script silently killed a CI scrub gate while the build stayed
 * green.
 * ------------------------------------------------------------------------- */

export interface TrackedContent extends TrackedFile {
  content: string;
}

const SHELL_EXTENSIONS = ['.sh', '.bash', '.zsh', '.ksh'];

function isScript(f: TrackedContent): boolean {
  if (SHELL_EXTENSIONS.some((e) => f.path.toLowerCase().endsWith(e))) return true;
  return f.content.startsWith('#!');
}

/** Line number (1-indexed) of the first CRLF, or 0 if there is none. */
function firstCrlfLine(content: string): number {
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.endsWith('\r')) return i + 1;
  }
  return 0;
}

/**
 * Does a .gitattributes rule pin this path's line endings?
 *
 * Either `eol=lf` (force LF on checkout) or `-text` (disable conversion
 * entirely) protects the file. Deliberately a small matcher: we need to know
 * whether the repo took a position, not to reimplement gitattributes.
 */
function isNormalised(path: string, gitattributes: string | null): boolean {
  if (!gitattributes) return false;

  for (const raw of gitattributes.split('\n')) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#')) continue;

    const [pattern, ...attrs] = line.split(/\s+/);
    if (!pattern) continue;

    const protects = attrs.some((a) => a === 'eol=lf' || a === '-text');
    if (!protects) continue;

    if (pattern === '*') return true;
    if (pattern.startsWith('*.')) {
      if (path.toLowerCase().endsWith(pattern.slice(1).toLowerCase())) return true;
      continue;
    }
    if (pattern === path) return true;
  }
  return false;
}

export function scanLineEndings(
  files: readonly TrackedContent[],
  gitattributes: string | null,
): Candidate[] {
  const out: Candidate[] = [];

  for (const f of files) {
    if (!isScript(f)) continue;

    const crlfLine = firstCrlfLine(f.content);

    if (crlfLine > 0) {
      // Already committed with CRLF. Normalisation cannot undo what is in the
      // index, so this is flagged regardless of .gitattributes.
      const shebang = f.content.startsWith('#!') && crlfLine === 1;
      out.push({
        check: 'A7',
        file: f.path,
        line: crlfLine,
        message: shebang
          ? `shebang line ends with a carriage return - the interpreter is looked up as ` +
            `"${f.content.slice(2, f.content.indexOf('\r')).trim()}\r" and the error will name ` +
            `anything but this`
          : `script is committed with CRLF line endings - a \r reaches the shell as part of the ` +
            `last token on each line`,
        severityIfReachable: 'BREAKS',
      });
      continue;
    }

    if (!isNormalised(f.path, gitattributes)) {
      out.push({
        check: 'A7',
        file: f.path,
        line: 1,
        message:
          `script has LF endings but no .gitattributes rule pins them - a Windows clone with ` +
          `core.autocrlf=true converts it to CRLF on checkout, breaking it for that user only`,
        severityIfReachable: 'RISKY',
      });
    }
  }

  return out;
}
