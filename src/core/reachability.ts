/**
 * Reachability - the core of the tool.
 *
 * Finding POSIX-isms is easy and worthless on its own. A `rm -rf` inside a
 * script only ever invoked by a Linux-only CI job is not a defect, and a tool
 * that says it is becomes noise the first week someone runs it on a real repo.
 *
 * A candidate is promoted to BREAKS only when it can execute on Windows.
 * Everything unresolvable is UNKNOWN. That is constraint 5, in code.
 */

import type { PlatformClaim } from './claim.ts';
import type { Reachability } from './verdict.ts';

export interface ReachabilityContext {
  claim: PlatformClaim;
  /**
   * `--strict-reachability`. Off by default: see the lifecycle assumption below.
   */
  strict: boolean;
}

/**
 * Scripts npm itself runs, or that a Windows user types verbatim. Under strict
 * mode these are the only ones we treat as proven-reachable.
 */
export const LIFECYCLE: ReadonlySet<string> = new Set([
  'test',
  'build',
  'start',
  'prepare',
  'prepublishOnly',
  'prepublish',
  'postinstall',
  'preinstall',
  'install',
]);

const DISCLAIMED: Reachability = { kind: 'suppressed', reason: 'platform-disclaimed' };

/**
 * The one pragmatic assumption in the tool, documented and flagged.
 *
 * Loose mode (default): every entry in `scripts` is reachable, because a
 * Windows user can type `npm run <anything>`. Strict mode narrows the proof to
 * the lifecycle set and reports the rest as UNKNOWN rather than guessing.
 */
export function forNpmScript(name: string, ctx: ReachabilityContext): Reachability {
  if (!ctx.claim.claimsWindows) return DISCLAIMED;
  if (!ctx.strict) return { kind: 'reachable' };
  return LIFECYCLE.has(name) ? { kind: 'reachable' } : { kind: 'undetermined' };
}

/**
 * Checkout-level defects - case collisions, reserved names, illegal characters,
 * over-long paths, symlinks. These break `git clone` itself, before a single
 * script runs, so strictness does not apply: the claim alone decides.
 */
export function forCheckout(ctx: ReachabilityContext): Reachability {
  return ctx.claim.claimsWindows ? { kind: 'reachable' } : DISCLAIMED;
}

/**
 * Source constructs, where the scanner has already determined whether a
 * `process.platform` guard excludes this construct on Windows.
 */
export function forGuardedConstruct(
  excludedByGuard: boolean,
  ctx: ReachabilityContext,
): Reachability {
  if (!ctx.claim.claimsWindows) return DISCLAIMED;
  if (excludedByGuard) return { kind: 'suppressed', reason: 'platform-guarded' };
  return { kind: 'reachable' };
}

/**
 * A file reached only through workflow jobs. If every job that references it
 * runs on a non-Windows image, the file cannot execute on Windows.
 */
export function forWorkflowReferencedFile(
  referencingRunsOn: readonly string[],
  ctx: ReachabilityContext,
): Reachability {
  if (!ctx.claim.claimsWindows) return DISCLAIMED;
  if (referencingRunsOn.length === 0) return { kind: 'undetermined' };
  const anyWindows = referencingRunsOn.some((r) => r.toLowerCase().includes('windows'));
  return anyWindows
    ? { kind: 'reachable' }
    : { kind: 'suppressed', reason: 'linux-only-call-path' };
}
