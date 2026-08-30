/**
 * Orchestration: turn a collected repo into findings.
 *
 * Every scanner is wrapped. A scanner that throws produces an UNKNOWN carrying
 * `scanner-crash`, which the honesty gate then refuses to call clean. A crashed
 * scanner must never be reportable as success - that is the failure mode this
 * whole design exists to prevent, and it is enforced here rather than hoped for.
 */

import { scanPaths, scanLineEndings, type TrackedFile, type TrackedContent } from './scan/git.ts';
import { scanScripts } from './scan/npmscripts.ts';
import { scanWorkflows, checkWindowsCoverage, type WorkflowFile } from './scan/ci.ts';
import { detectClaim, type PlatformClaim } from './core/claim.ts';
import { forCheckout, forNpmScript, type ReachabilityContext } from './core/reachability.ts';
import { decide, unvouchable, type Candidate, type Finding } from './core/verdict.ts';
import type { Coverage } from './core/honesty.ts';

export interface CollectedRepo {
  tracked: TrackedFile[];
  scripts: TrackedContent[];
  gitattributes: string | null;
  packageJson: { raw: string; parsed: Record<string, unknown> } | null;
  workflows: WorkflowFile[];
}

export interface AnalyzeOptions {
  strict: boolean;
}

/** Line of a script's key inside package.json, for a citable finding. */
export function findScriptLine(pkgRaw: string, scriptName: string): number {
  const lines = pkgRaw.split('\n');
  let inScripts = false;
  let depth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!inScripts) {
      if (/"scripts"\s*:\s*\{/.test(line)) {
        inScripts = true;
        depth = 1;
      }
      continue;
    }
    if (new RegExp(`"${scriptName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`).test(line)) {
      return i + 1;
    }
    depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
    if (depth <= 0) break;
  }
  return 1;
}

function guarded(name: string, file: string, fn: () => Candidate[]): {
  candidates: Candidate[];
  crash: Finding | null;
} {
  try {
    return { candidates: fn(), crash: null };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      candidates: [],
      crash: unvouchable(name, file, 1, `scanner "${name}" failed: ${detail}`, 'scanner-crash'),
    };
  }
}

export interface AnalysisResult {
  findings: Finding[];
  coverage: Coverage;
}

export function analyze(repo: CollectedRepo, options: AnalyzeOptions): AnalysisResult {
  const findings: Finding[] = [];

  // The CI scan runs first: its resolved images feed claim detection, and the
  // claim decides whether anything else counts at all.
  let runsOn: string[] = [];
  let unparseableWorkflows: { path: string; reason: string }[] = [];
  const ci = guarded('ci', '.github/workflows', () => {
    const scan = scanWorkflows(repo.workflows);
    runsOn = scan.runsOn;
    unparseableWorkflows = scan.unparseable;
    return scan.candidates;
  });
  if (ci.crash) findings.push(ci.crash);

  const pkg = repo.packageJson?.parsed as
    | { os?: string[]; engines?: Record<string, string> }
    | undefined;
  const claim: PlatformClaim = detectClaim({ pkg, workflowRunsOn: runsOn });
  const ctx: ReachabilityContext = { claim, strict: options.strict };

  for (const w of unparseableWorkflows) {
    findings.push(unvouchable('D17', w.path, 1, `could not read workflow: ${w.reason}`,
      'parse-failure'));
  }

  // D18 candidates are checkout-independent: a gate that cannot go red is a
  // defect whatever the claim, but a disclaimed repo suppresses it like
  // anything else.
  for (const c of ci.candidates) findings.push(decide(c, forCheckout(ctx)));

  const coverage = checkWindowsCoverage(runsOn, claim,
    repo.workflows[0]?.path ?? null);
  if (coverage) findings.push(decide(coverage, forCheckout(ctx)));

  // Checks A1-A6: the index alone.
  const paths = guarded('git', '.', () => scanPaths(repo.tracked));
  if (paths.crash) findings.push(paths.crash);
  for (const c of paths.candidates) findings.push(decide(c, forCheckout(ctx)));

  // Check A7: line endings.
  const endings = guarded('lineendings', '.',
    () => scanLineEndings(repo.scripts, repo.gitattributes));
  if (endings.crash) findings.push(endings.crash);
  for (const c of endings.candidates) findings.push(decide(c, forCheckout(ctx)));

  // Checks B8-B12: npm scripts, each with its own reachability.
  if (repo.packageJson) {
    const raw = repo.packageJson.raw;
    const scripts = (repo.packageJson.parsed['scripts'] ?? {}) as Record<string, string>;

    const npm = guarded('npmscripts', 'package.json',
      () => scanScripts(scripts, 'package.json', (n) => findScriptLine(raw, n)));
    if (npm.crash) findings.push(npm.crash);

    for (const c of npm.candidates) {
      const scriptName = c.message.match(/^script "([^"]+)"/)?.[1] ?? '';
      findings.push(decide(c, forNpmScript(scriptName, ctx)));
    }
  }

  // Coverage is what we examined, never what we found. A clean repo yields no
  // findings and must still report the denominator it was clean across.
  return { findings, coverage: { evaluated: repo.tracked.length } };
}
