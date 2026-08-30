/**
 * The claim model: does this repo promise to work on Windows?
 *
 * This decides whether a POSIX-ism is a defect or a documented boundary. A repo
 * that says "linux and darwin only" in its manifest is not lying to anyone, and
 * reporting its `rm -rf` as a defect would be the tool being wrong, loudly.
 */

export type ClaimEvidence =
  | 'windows-ci-job'
  | 'ecosystem-default'
  | 'os-field-excludes-win32'
  | 'docs-posix-only';

export interface PlatformClaim {
  claimsWindows: boolean;
  evidence: ClaimEvidence;
}

export interface ClaimInput {
  pkg?: { os?: string[]; engines?: Record<string, string> };
  /** Every `runs-on` value found across the repo's workflows. */
  workflowRunsOn: string[];
  /** Set when install/usage docs explicitly state POSIX-only. */
  docsDeclarePosixOnly?: boolean;
}

function osFieldExcludesWindows(os: string[] | undefined): boolean {
  if (!os || os.length === 0) return false;
  // npm's `os` field is either an allow-list or a deny-list of `!` entries.
  const denials = os.filter((e) => e.startsWith('!'));
  if (denials.length > 0) return denials.some((e) => e.slice(1).toLowerCase() === 'win32');
  return !os.some((e) => e.toLowerCase() === 'win32');
}

function isWindowsImage(runsOn: string): boolean {
  return runsOn.toLowerCase().includes('windows');
}

/**
 * Precedence matters and is deliberate:
 *
 * 1. The manifest's `os` field is the contract. It outranks a Windows CI job,
 *    because a package that declares it does not support win32 has told npm so,
 *    and npm refuses to install it there regardless of what CI runs.
 * 2. Docs that state POSIX-only.
 * 3. A Windows CI job - the strongest positive signal.
 * 4. Silence. npm's ecosystem default is cross-platform, so absent any signal a
 *    package IS claiming Windows support, and its defects count.
 */
export function detectClaim(input: ClaimInput): PlatformClaim {
  if (osFieldExcludesWindows(input.pkg?.os)) {
    return { claimsWindows: false, evidence: 'os-field-excludes-win32' };
  }
  if (input.docsDeclarePosixOnly === true) {
    return { claimsWindows: false, evidence: 'docs-posix-only' };
  }
  if (input.workflowRunsOn.some(isWindowsImage)) {
    return { claimsWindows: true, evidence: 'windows-ci-job' };
  }
  return { claimsWindows: true, evidence: 'ecosystem-default' };
}
