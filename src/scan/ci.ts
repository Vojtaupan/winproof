/**
 * The CI / claim scanner: checks D17-D18.
 *
 * D17 is the check that turns this tool from a linter into an argument: a repo
 * that claims cross-platform support and has never once run its suite on a
 * Windows image is not cross-platform, it is untested. That is also the number
 * the study reports.
 *
 * D18 brushes greenrot's check 13 deliberately and stops there. One check, not
 * a family - the two tools must not blur.
 *
 * A minimal line-oriented reader, not a conformant YAML parser. We need
 * `runs-on` values, matrix expansions and job-level `continue-on-error`, and
 * anything we cannot read confidently becomes an honest parse failure rather
 * than a guess.
 */

import type { Candidate } from '../core/verdict.ts';
import type { PlatformClaim } from '../core/claim.ts';

export interface WorkflowFile {
  path: string;
  content: string;
}

export interface WorkflowScan {
  /** Every image any job runs on, matrix expansions resolved. */
  runsOn: string[];
  candidates: Candidate[];
  /** Files we could not read confidently. */
  unparseable: { path: string; reason: string }[];
}

interface Job {
  name: string;
  line: number;
  runsOnRaw: string | null;
  continueOnError: boolean;
  continueOnErrorLine: number;
  matrix: Map<string, string[]>;
}

const isWindowsImage = (image: string) => image.toLowerCase().includes('windows');

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function parseInlineList(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return [];
  return trimmed
    .slice(1, -1)
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter((s) => s.length > 0);
}

/**
 * Resolve `${{ matrix.os }}` against the job's own matrix. An unresolvable
 * expression yields nothing rather than a literal - reporting `${{ matrix.os }}`
 * as an image name would be worse than reporting nothing.
 */
function resolveRunsOn(job: Job): string[] {
  const raw = job.runsOnRaw;
  if (!raw) return [];

  const expr = raw.match(/\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}/);
  if (expr) return job.matrix.get(expr[1]!) ?? [];

  const inline = parseInlineList(raw);
  if (inline.length > 0) return inline;

  const scalar = raw.trim().replace(/^['"]|['"]$/g, '');
  return scalar.length > 0 && !scalar.includes('${{') ? [scalar] : [];
}

function parseWorkflow(file: WorkflowFile): { jobs: Job[] } | { error: string } {
  const lines = file.content.split('\n');

  const jobsIndex = lines.findIndex((l) => /^jobs:\s*$/.test(l.trimEnd()) && indentOf(l) === 0);
  if (jobsIndex === -1) return { error: 'no top-level `jobs:` key' };

  const jobs: Job[] = [];
  let current: Job | null = null;
  let jobIndent: number | null = null;
  let matrixIndent: number | null = null;

  for (let i = jobsIndex + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim().length === 0 || line.trim().startsWith('#')) continue;

    const indent = indentOf(line);
    if (indent === 0) break; // left the jobs block

    const keyMatch = line.trim().match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (!keyMatch) continue;
    const [, key, rest] = keyMatch as unknown as [string, string, string];

    if (jobIndent === null) jobIndent = indent;

    if (indent === jobIndent) {
      current = {
        name: key, line: i + 1, runsOnRaw: null,
        continueOnError: false, continueOnErrorLine: 0, matrix: new Map(),
      };
      jobs.push(current);
      matrixIndent = null;
      continue;
    }

    if (!current) continue;

    if (key === 'runs-on') current.runsOnRaw = rest;
    else if (key === 'continue-on-error' && rest.trim() === 'true') {
      current.continueOnError = true;
      current.continueOnErrorLine = i + 1;
    } else if (key === 'matrix') {
      matrixIndent = indent;
    } else if (matrixIndent !== null && indent > matrixIndent) {
      const values = parseInlineList(rest);
      if (values.length > 0) current.matrix.set(key, values);
    } else if (matrixIndent !== null && indent <= matrixIndent) {
      matrixIndent = null;
    }
  }

  return { jobs };
}

export function scanWorkflows(files: readonly WorkflowFile[]): WorkflowScan {
  const runsOn = new Set<string>();
  const candidates: Candidate[] = [];
  const unparseable: { path: string; reason: string }[] = [];

  for (const file of files) {
    const parsed = parseWorkflow(file);
    if ('error' in parsed) {
      unparseable.push({ path: file.path, reason: parsed.error });
      continue;
    }

    for (const job of parsed.jobs) {
      const images = resolveRunsOn(job);
      for (const image of images) runsOn.add(image);

      if (job.continueOnError && images.some(isWindowsImage)) {
        candidates.push({
          check: 'D18',
          file: file.path,
          line: job.continueOnErrorLine,
          message:
            `job "${job.name}" runs on Windows but carries continue-on-error: true - it runs and ` +
            `cannot go red, so the Windows coverage it appears to give is not coverage`,
          severityIfReachable: 'BREAKS',
        });
      }
    }
  }

  return { runsOn: [...runsOn], candidates, unparseable };
}

/**
 * D17 - the repo promises Windows support and no job has ever run there.
 *
 * Only fires when CI exists. A repo with no CI at all has not claimed anything
 * about Windows through CI, and accusing it here would be reasoning from
 * absence.
 */
export function checkWindowsCoverage(
  runsOn: readonly string[],
  claim: PlatformClaim,
  workflowPath: string | null,
): Candidate | null {
  if (!claim.claimsWindows) return null;
  if (workflowPath === null || runsOn.length === 0) return null;
  if (runsOn.some(isWindowsImage)) return null;

  return {
    check: 'D17',
    file: workflowPath,
    line: 1,
    message:
      `this package claims Windows support (${claim.evidence}) but no CI job has ever run on a ` +
      `Windows image - the platform is never tested`,
    severityIfReachable: 'RISKY',
  };
}
