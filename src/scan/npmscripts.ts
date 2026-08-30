/**
 * The npm-scripts scanner: checks B8-B12.
 *
 * npm runs `scripts` through **cmd.exe** on Windows by default. That is the
 * whole basis of this family: constructs written for `sh` are not merely
 * unidiomatic there, they are handed to a shell with different grammar.
 *
 * This is also where naive tools generate the noise that kills them, so the
 * no-op list at the bottom of the design is enforced by tests, not comments:
 * `&&`, `||`, relative forward-slash paths and ordinary tool invocations must
 * produce nothing at all.
 */

import type { Candidate } from '../core/verdict.ts';

/**
 * Commands cmd.exe does not have. Deliberately excludes `echo`, `cd`, `mkdir`,
 * `set` and `del`, which it does - flagging those would be a false accusation
 * on the most common scripts in the ecosystem.
 */
const POSIX_ONLY_COMMANDS = new Set([
  'rm', 'cp', 'mv', 'touch', 'chmod', 'chown', 'ln', 'which',
  'cat', 'sed', 'awk', 'grep', 'head', 'tail', 'export', 'source',
  'pwd', 'ls', 'basename', 'dirname', 'printf',
]);

/** POSIX filesystem roots. A relative path with slashes is NOT one of these. */
const POSIX_SYSTEM_PATHS = ['/tmp', '/usr', '/dev', '/etc', '/var', '/opt', '/home', '/root'];

const ENV_PREFIX = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** A leading redirection operator: `2>`, `>`, `>>`, `<`. */
const REDIRECT_PREFIX = /^\d*[<>]+/;

/**
 * Is this token an ABSOLUTE POSIX system path?
 *
 * The absoluteness is the whole check. `./scripts/dev` is not `/dev`, and
 * `src/etc` is not `/etc` - accusing those would be exactly the false-positive
 * class this tool exists to avoid. A path only qualifies when it starts at the
 * root, after any redirection operator is stripped.
 */
function posixSystemPathIn(token: string): string | null {
  const path = token.replace(REDIRECT_PREFIX, '');
  if (!path.startsWith('/')) return null;

  for (const p of POSIX_SYSTEM_PATHS) {
    if (path === p || path.startsWith(`${p}/`)) return p;
  }
  return null;
}

interface SimpleCommand {
  tokens: string[];
}

/**
 * Split a script into simple commands on shell operators, respecting quotes.
 *
 * Not a shell parser and does not need to be: we need command positions and
 * argument text, not semantics.
 */
function parse(script: string): { commands: SimpleCommand[]; hadSingleQuote: boolean } {
  const commands: SimpleCommand[] = [];
  let tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hadSingleQuote = false;

  const endToken = () => {
    if (current.length > 0) {
      tokens.push(current);
      current = '';
    }
  };
  const endCommand = () => {
    endToken();
    if (tokens.length > 0) commands.push({ tokens });
    tokens = [];
  };

  for (let i = 0; i < script.length; i++) {
    const ch = script[i]!;

    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      if (ch === "'") hadSingleQuote = true;
      continue;
    }
    if (ch === '&' || ch === '|' || ch === ';') {
      // Collapse && and || into one separator.
      if (script[i + 1] === ch) i++;
      endCommand();
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      endToken();
      continue;
    }
    current += ch;
  }
  endCommand();

  return { commands, hadSingleQuote };
}

/** The command token of a simple command, skipping any `VAR=value` prefixes. */
function commandToken(tokens: readonly string[]): { token: string | undefined; envPrefixes: number } {
  let i = 0;
  while (i < tokens.length && ENV_PREFIX.test(tokens[i]!)) i++;
  return { token: tokens[i], envPrefixes: i };
}

export function scanScripts(
  scripts: Record<string, string>,
  pkgPath: string,
  lineOf: (scriptName: string) => number,
): Candidate[] {
  const out: Candidate[] = [];

  for (const [name, script] of Object.entries(scripts)) {
    const line = lineOf(name);
    const at = (check: string, message: string, severity: 'BREAKS' | 'RISKY' = 'BREAKS') =>
      out.push({ check, file: pkgPath, line, message: `script "${name}": ${message}`,
                 severityIfReachable: severity });

    const { commands, hadSingleQuote } = parse(script);

    let flaggedEnv = false;
    let flaggedPosixPath = false;
    let flaggedSubstitution = false;

    for (const cmd of commands) {
      const { token, envPrefixes } = commandToken(cmd.tokens);

      // B8 - inline environment prefix.
      if (envPrefixes > 0 && !flaggedEnv) {
        flaggedEnv = true;
        at('B8', `sets an environment variable inline (\`${cmd.tokens[0]}\`). cmd.exe has no such ` +
              `syntax and will look for a program by that literal name`);
      }

      // B9 - a command cmd.exe does not have.
      if (token) {
        const base = token.toLowerCase();
        if (POSIX_ONLY_COMMANDS.has(base)) {
          at('B9', `runs \`${base}\`, which does not exist on cmd.exe`);
        } else if (base === 'mkdir' && cmd.tokens.includes('-p')) {
          at('B9', 'runs `mkdir -p`; cmd.exe has mkdir but rejects the -p flag');
        }
      }

      // B10 - POSIX system paths, including redirection to /dev/null.
      if (!flaggedPosixPath) {
        for (const t of cmd.tokens) {
          const hit = posixSystemPathIn(t);
          if (hit) {
            flaggedPosixPath = true;
            at('B10', `references the POSIX path \`${hit}\`, which does not exist on Windows`);
            break;
          }
        }
      }
    }

    // B11 - command substitution. Checked on the raw text: cmd.exe performs no
    // substitution at all, so the literal characters reach the program.
    if (!flaggedSubstitution && (/\$\(/.test(script) || script.includes('`'))) {
      flaggedSubstitution = true;
      at('B11', 'uses command substitution (`$(...)` or backticks); cmd.exe passes the text ' +
           'through literally instead of evaluating it');
    }

    // B12 - single-quoted arguments. RISKY rather than BREAKS on purpose: the
    // quotes reach the program verbatim, which usually but not always breaks
    // its parsing, and a false BREAKS costs more than a missed one.
    if (hadSingleQuote) {
      at('B12', 'uses single quotes; cmd.exe does not strip them, so the program receives them ' +
           'as part of the argument', 'RISKY');
    }
  }

  return out;
}
