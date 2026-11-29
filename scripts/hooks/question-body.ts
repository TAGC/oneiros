/**
 * A Claude Code PreToolUse hook on Bash: refuses a `gh` command that writes a question issue's
 * body (`kind:open` or `kind:conflict`), so every question body goes through
 * `bun run question:publish`, which renders it in the format and checks it. Reads the hook's
 * JSON on stdin; exits 2 with the reason on stderr to block, 0 to allow.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { liveGitHub, NotAQuestion } from '../github';

const LABEL = /\bkind:(?:open|conflict)\b/;

/**
 * The commands in a shell line, each as its words with quotes removed. Commands end at an
 * unquoted `;`, `&`, `|`, newline, parenthesis or backtick, so `$(gh …)` and `(gh …)` count as
 * commands of their own, and text inside quotes never splits a command.
 */
export function commands(line: string): string[][] {
  const out: string[][] = [];
  let words: string[] = [];
  let word: string | undefined;
  let quote: '"' | "'" | undefined;
  const endWord = () => {
    if (word !== undefined) words.push(word);
    word = undefined;
  };
  const endCommand = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = undefined;
      else if (c === '\\' && quote === '"' && i + 1 < line.length) word = (word ?? '') + line[++i];
      else word = (word ?? '') + c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (c === '\\' && i + 1 < line.length) {
      word = (word ?? '') + line[++i];
    } else if (/[;&|\n()`]/.test(c)) {
      endCommand();
    } else if (c === '$' && line[i + 1] === '(') {
      endCommand();
      i++;
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word = (word ?? '') + c;
    }
  }
  endCommand();
  return out;
}

/** Words before the command itself: variable settings, and `sudo`, `env`, `command`, `timeout N`. */
function program(words: string[]): string[] {
  let i = 0;
  while (i < words.length) {
    if (/^\w+=/.test(words[i]) || ['sudo', 'env', 'command', 'exec'].includes(words[i])) i++;
    else if (words[i] === 'timeout') i += 2;
    else break;
  }
  return words.slice(i);
}

/** Flags of `gh` subcommands that take a value, so their value is no issue argument. */
const VALUED = new Set([
  '-R',
  '--repo',
  '-t',
  '--title',
  '-b',
  '--body',
  '-F',
  '--body-file',
  '-l',
  '--label',
  '--add-label',
  '--remove-label',
  '-a',
  '--assignee',
  '--add-assignee',
  '--remove-assignee',
  '-m',
  '--milestone',
  '-p',
  '--project',
  '--add-project',
  '--remove-project',
  '-T',
  '--template',
  '-X',
  '--method',
  '-f',
  '--raw-field',
  '--field',
  '-H',
  '--header',
  '--input',
  '-q',
  '--jq',
  '--cache',
]);

interface Parsed {
  /** Each flag's values, by flag name; `--flag=value` and `-fvalue` forms included. */
  flags: Map<string, string[]>;
  /** The words that are no flag or flag value. */
  args: string[];
}

function parse(words: string[]): Parsed {
  const flags = new Map<string, string[]>();
  const args: string[] = [];
  const add = (flag: string, value: string) => flags.set(flag, [...(flags.get(flag) ?? []), value]);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const long = /^(--[\w-]+)=(.*)$/s.exec(w);
    const short = /^(-[a-zA-Z])(.+)$/s.exec(w);
    if (long) add(long[1], long[2]);
    else if (VALUED.has(w)) add(w, words[++i] ?? '');
    else if (short && VALUED.has(short[1])) add(short[1], short[2]);
    else if (w.startsWith('-')) add(w, '');
    else args.push(w);
  }
  return { flags, args };
}

const has = (p: Parsed, ...names: string[]) => names.some((n) => p.flags.has(n));
const values = (p: Parsed, ...names: string[]) => names.flatMap((n) => p.flags.get(n) ?? []);

/** An issue argument as a number: `142`, `#142` or an issue URL. */
function issueNumber(arg: string): number | undefined {
  const m = /^#?(\d+)$/.exec(arg) ?? /\/issues\/(\d+)\/?$/.exec(arg);
  return m ? Number(m[1]) : undefined;
}

/**
 * What a command would write. A `body` write to an issue is refused when it is a question, a
 * `label` write when it makes an issue a question without the publisher, and a write to `'new'`
 * always: a new question issue, or a GraphQL issue mutation, whose issue cannot be told.
 */
export interface Write {
  issue: number | 'new';
  what: 'body' | 'label';
}

/**
 * Every question body or label write a shell line makes with `gh`. Only a `gh` that starts a
 * command counts, so text that mentions one (a commit message) passes. `--input` files are read
 * from `cwd` to see the labels a new issue gets.
 */
export function writes(line: string, cwd = process.cwd()): Write[] {
  const found: Write[] = [];
  for (const words of commands(line)) {
    const [gh, group, verb, ...rest] = program(words);
    if (gh !== 'gh') continue;
    if (group === 'issue' && verb === 'create') {
      const p = parse(rest);
      if (LABEL.test(values(p, '-l', '--label').join(',')))
        found.push({ issue: 'new', what: 'body' });
    } else if (group === 'issue' && verb === 'edit') {
      const p = parse(rest);
      const issues = p.args.map(issueNumber).filter((n) => n !== undefined);
      if (has(p, '-b', '--body', '-F', '--body-file'))
        found.push(...issues.map((issue) => ({ issue, what: 'body' as const })));
      if (LABEL.test(values(p, '--add-label').join(',')))
        found.push(...issues.map((issue) => ({ issue, what: 'label' as const })));
    } else if (group === 'api') {
      const p = parse([verb, ...rest].filter((w) => w !== undefined));
      const endpoint = p.args[0] ?? '';
      const fields = values(p, '-f', '-F', '--field', '--raw-field');
      const input = values(p, '--input')[0];
      const readable = !!input && input !== '-' && existsSync(resolvePath(cwd, input));
      const inputText = readable ? readFileSync(resolvePath(cwd, input!), 'utf8') : '';
      // An input it cannot read (stdin, or a file not there yet) may hold anything.
      const unknown = input !== undefined && !readable;
      if (endpoint === 'graphql') {
        const query = [...fields, inputText].join('\n');
        if (/\b(?:createIssue|updateIssue)\b/.test(query) && /\bbody\b/.test(query))
          found.push({ issue: 'new', what: 'body' });
        continue;
      }
      const target = /(?:^|\/)issues(?:\/(\d+)(\/labels)?)?\/?$/.exec(endpoint.split('?')[0]);
      const method = values(p, '-X', '--method')[0]?.toUpperCase();
      if (!target || method === 'GET' || (!fields.length && input === undefined)) continue;
      const sent = [...fields, inputText].join('\n');
      if (target[2]) {
        if (LABEL.test(sent)) found.push({ issue: Number(target[1]), what: 'label' });
      } else if (target[1] === undefined) {
        if (LABEL.test(sent) || unknown) found.push({ issue: 'new', what: 'body' });
      } else {
        const issue = Number(target[1]);
        if (/\bbody\b/.test(sent) || unknown) found.push({ issue, what: 'body' });
        if (LABEL.test(sent)) found.push({ issue, what: 'label' });
      }
    }
  }
  return found;
}

function isQuestion(issue: number): boolean {
  try {
    liveGitHub().question(issue);
    return true;
  } catch (error) {
    // Unknown: count it as a question, since the check that guards question bodies cannot be skipped.
    return !(error instanceof NotAQuestion);
  }
}

/** Why the command is refused, or `undefined` to allow it. */
export function refusal(
  line: string,
  question = isQuestion,
  cwd = process.cwd(),
): string | undefined {
  const refused = writes(line, cwd).filter((w) =>
    w.issue === 'new' ? true : w.what === 'body' ? question(w.issue) : !question(w.issue),
  );
  if (!refused.length) return undefined;
  const which = [
    ...new Set(
      refused.map((w) =>
        w.issue === 'new'
          ? 'a new question issue (or an issue GitHub names only by its id)'
          : w.what === 'body'
            ? `the body of question #${w.issue}`
            : `#${w.issue} into a question by its label`,
      ),
    ),
  ].join(', ');
  return `Refused: this writes ${which} with gh. Question bodies go only through \`bun run question:publish <plan.yaml> [--issue N] --live\`, which writes the format and checks it. Read an existing one as a plan with \`bun run question:read <N>\`.`;
}

if (import.meta.main) {
  const input = JSON.parse(await Bun.stdin.text()) as {
    cwd?: string;
    tool_input?: { command?: string };
  };
  const why = refusal(input.tool_input?.command ?? '', isQuestion, input.cwd ?? process.cwd());
  if (why) {
    console.error(why);
    process.exit(2);
  }
}
