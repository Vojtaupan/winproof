/**
 * The verdict model.
 *
 * Portability's core question is not "is this construct POSIX-only" - that part
 * is easy, and a tool that stops there is noise by week two. The question is
 * "can this construct execute on Windows". Constraint 5 of the design lives
 * here, in one function: an accusation requires proven reachability, and
 * anything unproven is UNKNOWN.
 */

export type Verdict = 'BREAKS' | 'RISKY' | 'SAFE' | 'UNKNOWN';

/** Why we could not vouch. Machine-readable so the report can break it down. */
export type UnknownReason =
  | 'parse-failure'
  | 'reachability-undetermined'
  | 'scanner-crash'
  | 'unreadable-index';

/**
 * Why a construct we saw was not counted against the repo. Recorded rather than
 * discarded: showing the reader what we chose not to accuse is how the tool
 * earns the right to be believed about what it does accuse.
 */
export type SafeReason =
  | 'platform-guarded'
  | 'os-field-excludes-win32'
  | 'linux-only-call-path'
  | 'platform-disclaimed'
  | 'no-defect';

/** A construct a scanner found, before reachability is known. */
export interface Candidate {
  /** Check id, e.g. 'A1', 'B8', 'D17'. */
  check: string;
  /** Repo-relative, POSIX-normalised. */
  file: string;
  /** 1-indexed. */
  line: number;
  message: string;
  /** What this becomes if it turns out to be reachable on Windows. */
  severityIfReachable: 'BREAKS' | 'RISKY';
}

export type Reachability =
  | { kind: 'reachable' }
  | { kind: 'suppressed'; reason: SafeReason }
  | { kind: 'undetermined' };

export interface Finding {
  check: string;
  file: string;
  line: number;
  message: string;
  verdict: Verdict;
  safeReason?: SafeReason;
  unknownReason?: UnknownReason;
}

/**
 * The only legal way to turn a candidate into a finding.
 *
 * Every candidate is effectively UNKNOWN until a discharged proof obligation
 * moves it. There is deliberately no path from `undetermined` to BREAKS.
 */
export function decide(candidate: Candidate, reachability: Reachability): Finding {
  const base = {
    check: candidate.check,
    file: candidate.file,
    line: candidate.line,
    message: candidate.message,
  };

  switch (reachability.kind) {
    case 'reachable':
      return { ...base, verdict: candidate.severityIfReachable };
    case 'suppressed':
      return { ...base, verdict: 'SAFE', safeReason: reachability.reason };
    case 'undetermined':
      return { ...base, verdict: 'UNKNOWN', unknownReason: 'reachability-undetermined' };
  }
}

/** A finding we could not even form a candidate for - a parse or scanner failure. */
export function unvouchable(
  check: string,
  file: string,
  line: number,
  message: string,
  reason: UnknownReason,
): Finding {
  return { check, file, line, message, verdict: 'UNKNOWN', unknownReason: reason };
}
