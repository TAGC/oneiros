/**
 * A Claude Code PreToolUse hook on Bash: refuses a `gh` command that writes a theory issue's
 * body (`kind:theory`), so every theory body goes through `bun run theory:publish`, which checks
 * each quote and status against what it cites. Reads the hook's JSON on stdin; exits 2 with the
 * reason on stderr to block, 0 to allow.
 */
import { liveGitHub } from '../github';

const LABEL = 'kind:theory';

/** Where a command starts: after `(`, `$(`, `sudo`, `env`, `timeout N` or variable settings. */
const START = String.raw`^\s*(?:\$?\(\s*|\w+=\$\(\s*|(?:sudo|env|command|timeout\s+\S+)\s+|\w+=\S*\s+)*`;
const CREATE = new RegExp(`${START}gh\\s+issue\\s+create\\b`);
const EDIT = new RegExp(`${START}gh\\s+issue\\s+edit\\s+#?(\\d+)\\b`);
const API = new RegExp(`${START}gh\\s+api\\b.*?\\/issues\\/(\\d+)(?![\\d/])`);

/**
 * The issue numbers a command would write a body to, or `'new'` for a new theory issue. Only a
 * `gh` that starts a command counts, so text that mentions one (a commit message) passes.
 */
export function bodyWrites(command: string): (number | 'new')[] {
  const found: (number | 'new')[] = [];
  for (const part of command.split(/&&|\|\||;|\||\n/)) {
    if (CREATE.test(part) && part.includes(LABEL)) found.push('new');
    const edit = EDIT.exec(part);
    if (edit && /\s(?:--body|--body-file|-b|-F)\b/.test(part)) found.push(Number(edit[1]));
    const api = API.exec(part);
    if (
      api &&
      /\bbody\b/.test(part) &&
      /-X\s*PATCH|--method\s+PATCH|\s-[fF]\s|--input\b|--field\b|--raw-field\b/.test(part)
    )
      found.push(Number(api[1]));
  }
  return found;
}

function isTheory(issue: number): boolean {
  try {
    return liveGitHub().issueText(issue).labels.includes(LABEL);
  } catch {
    // Unknown: refuse, since the check that guards theory bodies cannot be skipped.
    return true;
  }
}

/** Why the command is refused, or `undefined` to allow it. */
export function refusal(command: string, theory = isTheory): string | undefined {
  const writes = bodyWrites(command).filter((w) => w === 'new' || theory(w));
  if (!writes.length) return undefined;
  const which = writes.map((w) => (w === 'new' ? 'a new theory issue' : `theory #${w}`)).join(', ');
  return `Refused: this writes the body of ${which} with gh. Theory bodies go only through \`bun run theory:publish <plan.yaml> [--issue N] --live\`, which checks every quote and status against its source. Read an existing one as a plan with \`bun run theory:read <N>\`.`;
}

if (import.meta.main) {
  const input = JSON.parse(await Bun.stdin.text()) as { tool_input?: { command?: string } };
  const why = refusal(input.tool_input?.command ?? '');
  if (why) {
    console.error(why);
    process.exit(2);
  }
}
