/**
 * Collect a repo from disk. Read-only, always: nothing is written, moved or
 * normalized. Deleting everything winproof produced loses nothing.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CollectedRepo } from '../analyze.ts';
import type { TrackedFile, TrackedContent } from '../scan/git.ts';
import type { WorkflowFile } from '../scan/ci.ts';

const SHELL_EXTENSIONS = ['.sh', '.bash', '.zsh', '.ksh'];
const SHEBANG_DIRS = ['bin/', 'scripts/', 'tools/'];
/** Big enough for any script, small enough that a stray binary costs nothing. */
const MAX_READ_BYTES = 512 * 1024;

export class NotARepo extends Error {}

function gitLsFiles(repoPath: string): TrackedFile[] {
  let stdout: string;
  try {
    stdout = execFileSync('git', ['ls-files', '-s', '-z'], {
      cwd: repoPath,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new NotARepo(`not a git repository (or git is unavailable): ${repoPath}`);
  }

  const out: TrackedFile[] = [];
  for (const entry of stdout.split('\0')) {
    if (entry.length === 0) continue;
    // "<mode> <sha> <stage>\t<path>"
    const tab = entry.indexOf('\t');
    if (tab === -1) continue;
    const mode = entry.slice(0, entry.indexOf(' '));
    const path = entry.slice(tab + 1);
    if (mode.length > 0 && path.length > 0) out.push({ mode, path });
  }
  return out;
}

function readIfPresent(repoPath: string, relative: string): string | null {
  const full = join(repoPath, relative);
  try {
    if (!existsSync(full)) return null;
    return readFileSync(full, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Which tracked files might carry a shebang worth checking. We do not read the
 * whole repo: shell extensions always, plus extensionless files in the
 * directories scripts actually live in.
 */
function scriptCandidates(tracked: readonly TrackedFile[]): TrackedFile[] {
  return tracked.filter((f) => {
    const lower = f.path.toLowerCase();
    if (SHELL_EXTENSIONS.some((e) => lower.endsWith(e))) return true;
    const base = lower.slice(lower.lastIndexOf('/') + 1);
    const extensionless = !base.includes('.');
    return extensionless && SHEBANG_DIRS.some((d) => lower.startsWith(d));
  });
}

function collectWorkflows(repoPath: string): WorkflowFile[] {
  const dir = join(repoPath, '.github', 'workflows');
  if (!existsSync(dir)) return [];

  const out: WorkflowFile[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }

  for (const name of entries) {
    if (!/\.ya?ml$/i.test(name)) continue;
    const content = readIfPresent(repoPath, `.github/workflows/${name}`);
    if (content !== null) out.push({ path: `.github/workflows/${name}`, content });
  }
  return out;
}

export function collect(repoPath: string): CollectedRepo {
  const tracked = gitLsFiles(repoPath);

  const scripts: TrackedContent[] = [];
  for (const f of scriptCandidates(tracked)) {
    const content = readIfPresent(repoPath, f.path);
    if (content !== null && content.length <= MAX_READ_BYTES) {
      scripts.push({ ...f, content });
    }
  }

  const pkgRaw = readIfPresent(repoPath, 'package.json');
  let packageJson: CollectedRepo['packageJson'] = null;
  if (pkgRaw !== null) {
    try {
      packageJson = { raw: pkgRaw, parsed: JSON.parse(pkgRaw) as Record<string, unknown> };
    } catch {
      // An unreadable manifest is not a clean manifest; analyze() will see null
      // and the claim falls back to the ecosystem default rather than guessing.
      packageJson = null;
    }
  }

  return {
    tracked,
    scripts,
    gitattributes: readIfPresent(repoPath, '.gitattributes'),
    packageJson,
    workflows: collectWorkflows(repoPath),
  };
}
