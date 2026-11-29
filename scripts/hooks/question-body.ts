/**
 * A Claude Code PreToolUse hook on Bash: refuses a `gh` command that writes a question issue's
 * body (`kind:open` or `kind:conflict`), so every question body goes through
 * `bun run question:publish`, which renders it in the format and checks it. Reads the hook's
 * JSON on stdin; exits 2 with the reason on stderr to block, 0 to allow.
 */
import { liveGitHub, NotAQuestion } from '../github';

const LABEL = /\bkind:(?:open|conflict)\b/;

/** Where a command starts: after `(`, `$(`, `sudo`, `env`, `timeout N` or variable settings. */
const START = String.raw`^\s*(?:\$?\(\s*|\w+=\$\(\s*|(?:sudo|env|command|timeout\s+\S+)\s+|\w+=\S*\s+)*`;
const CREATE = new RegExp(`${START}gh\\s+issue\\s+create\\b`);
const EDIT = new RegExp(`${START}gh\\s+issue\\s+edit\\s+#?(\\d+)\\b`);
const API = new RegExp(`${START}gh\\s+api\\b.*?\\/issues(?:\\/(\\d+))?(?![\\d/\\w])`);
/** The flags that send a body or fields to `gh api`. */
const API_WRITE =
  /\s-[fF]\s|--input\b|--field\b|--raw-field\b|-X\s*(?:PATCH|POST)|--method\s+(?:PATCH|POST)/;

/**
 * The issue numbers a command would write a body to, or `'new'` for a new question issue. Only
 * a `gh` that starts a command counts, so text that mentions one (a commit message) passes.
 */
export function bodyWrites(command: string): (number | 'new')[] {
  const found: (number | 'new')[] = [];
  for (const part of command.split(/&&|\|\||;|\||\n/)) {
    if (CREATE.test(part) && LABEL.test(part)) found.push('new');
    const edit = EDIT.exec(part);
    if (edit && /\s(?:--body|--body-file|-b|-F)\b/.test(part)) found.push(Number(edit[1]));
    const api = API.exec(part);
    if (!api || !API_WRITE.test(part)) continue;
    if (api[1] === undefined) {
      if (LABEL.test(part)) found.push('new');
    } else if (/\bbody\b/.test(part)) found.push(Number(api[1]));
  }
  return found;
}

function isQuestion(issue: number): boolean {
  try {
    liveGitHub().question(issue);
    return true;
  } catch (error) {
    // Unknown: refuse, since the check that guards question bodies cannot be skipped.
    return !(error instanceof NotAQuestion);
  }
}

/** Why the command is refused, or `undefined` to allow it. */
export function refusal(command: string, question = isQuestion): string | undefined {
  const writes = bodyWrites(command).filter((w) => w === 'new' || question(w));
  if (!writes.length) return undefined;
  const which = writes
    .map((w) => (w === 'new' ? 'a new question issue' : `question #${w}`))
    .join(', ');
  return `Refused: this writes the body of ${which} with gh. Question bodies go only through \`bun run question:publish <plan.yaml> [--issue N] --live\`, which writes the format and checks it. Read an existing one as a plan with \`bun run question:read <N>\`.`;
}

if (import.meta.main) {
  const input = JSON.parse(await Bun.stdin.text()) as { tool_input?: { command?: string } };
  const why = refusal(input.tool_input?.command ?? '');
  if (why) {
    console.error(why);
    process.exit(2);
  }
}
