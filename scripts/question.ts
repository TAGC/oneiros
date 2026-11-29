/**
 * Question issues (`kind:open`, `kind:conflict`) from a plan: the body is written only by the
 * question format module, so its shape is right by construction. Dry run by default; a live
 * run ends by pulling, so the question cache matches GitHub. Needs the `gh` CLI, signed in.
 * Usage:
 *   bun run question:publish <plan.yaml>                  dry run: the title, labels, body,
 *                                                         problems and warnings
 *   bun run question:publish <plan.yaml> --live           open the issue with its labels
 *   bun run question:publish <plan.yaml> --issue N        dry run of replacing #N's title,
 *                                                         body, kind and area
 *   bun run question:publish <plan.yaml> --issue N --live
 *   bun run question:read <N>                             an issue as a plan, with every place
 *                                                         it departs from the format
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { loadQuestions } from '../src/lib/questions';
import {
  type QuestionPlan,
  readQuestion,
  renderQuestion,
  type ValidateContext,
  validateQuestion,
} from '../src/lib/questions/question-format';
import { forbiddenTerms } from '../src/lib/text-rules';
import { type GitHub, liveGitHub, NotAQuestion } from './github';
import { CACHE, pull } from './pull';
import type { RunOptions } from './run';

const ROOT = join(import.meta.dirname, '..');

/** The checks beyond the plan's own: the cache comes from `cache`, the rest from here. */
type Checks = Omit<ValidateContext, 'questions' | 'number'>;

interface PublishOptions extends RunOptions {
  /** The question issue to replace; a new issue when absent. */
  issue?: number;
  checks?: Checks;
}

/** The kind and area labels a plan sets; every other label an issue has stays. */
const isPlanLabel = (label: string) => /^(kind|area):/.test(label);

const labelNames = (labels: ({ name: string } | string)[]) =>
  labels.map((l) => (typeof l === 'string' ? l : l.name));

/**
 * Renders a plan's YAML and checks it: prints the title, labels and body, and when live opens
 * the issue (or replaces an existing question's title, body, kind and area). False when the
 * plan has problems; nothing is written then.
 */
export function publishQuestion(github: GitHub, planText: string, options: PublishOptions) {
  const { live, issue, cache, log, warn = log, checks = {} } = options;
  let input: unknown;
  try {
    input = parseYaml(planText);
  } catch (error) {
    warn(`error: the plan is not YAML: ${(error as Error).message}`);
    return false;
  }
  const questions = loadQuestions(cache);
  const { problems, warnings } = validateQuestion(input, { ...checks, questions, number: issue });
  for (const w of warnings) warn(`warning: ${w}`);
  if (problems.length) {
    for (const p of problems) warn(`error: ${p}`);
    return false;
  }
  const text = renderQuestion(input as QuestionPlan);
  // The format must read back what it wrote; a departure here is a bug in the module.
  const back = readQuestion(text).departures;
  if (back.length) {
    for (const d of back) warn(`error: the rendered body does not read back: ${d}`);
    return false;
  }

  let labels = text.labels;
  if (issue !== undefined) {
    let current: string[];
    try {
      current = labelNames(github.question(issue).labels);
    } catch (error) {
      if (!(error instanceof NotAQuestion)) throw error;
      warn(`error: #${issue} is not a question issue`);
      return false;
    }
    labels = [...current.filter((l) => !isPlanLabel(l)), ...text.labels];
    if (current.toSorted().join() === labels.toSorted().join()) labels = [];
  }

  log(text.title);
  log(`Labels: ${text.labels.join(', ')}`);
  log('');
  log(text.body);
  log('');
  if (!live) {
    log(
      issue === undefined
        ? 'Dry run: would open a new question issue. Add --live to open it.'
        : `Dry run: would replace #${issue}'s title and body${labels.length ? ' and set its labels' : ''}. Add --live to do it.`,
    );
    return true;
  }
  if (issue !== undefined) {
    github.editIssue(issue, {
      title: text.title,
      body: text.body,
      ...(labels.length && { labels }),
    });
    log(`Replaced #${issue}'s title and body${labels.length ? ' and set its labels' : ''}.`);
  } else {
    log(`Opened #${github.createIssue(text, text.labels)}.`);
  }
  log(pull(github, cache));
  return true;
}

/** A question issue read as a plan, with its departures from the format and its findings. */
export function readQuestionIssue(
  github: GitHub,
  number: number,
  { cache, checks = {} }: { cache: string; checks?: Checks },
) {
  const issue = github.question(number);
  const { plan, departures } = readQuestion({
    title: issue.title,
    body: issue.body ?? '',
    labels: labelNames(issue.labels),
  });
  const questions = loadQuestions(cache);
  return {
    plan: stringifyYaml(plan, { lineWidth: 0 }).trim(),
    departures,
    ...validateQuestion(plan, { ...checks, questions, number }),
  };
}

/**
 * The English words cspell does not know, with the repo's British English configuration. The
 * text goes in on stdin as a Markdown file under `docs/`, which the configuration covers.
 */
function cspell(markdown: string): string[] {
  const run = Bun.spawnSync(
    [
      join(ROOT, 'node_modules/.bin/cspell'),
      'lint',
      '--no-progress',
      '--no-summary',
      '--words-only',
      '--unique',
      'stdin://docs/question.md',
    ],
    { cwd: ROOT, stdin: Buffer.from(markdown) },
  );
  if (run.exitCode !== 0 && run.exitCode !== 1)
    throw new Error(`cspell failed: ${run.stderr.toString()}`);
  return run.stdout.toString().split('\n').filter(Boolean);
}

/** The repo's own checks: spelling, Chinese terms and allowed red links. */
function repoChecks(): Checks {
  const redlinks = JSON.parse(readFileSync(join(ROOT, 'src/data/redlinks.json'), 'utf8'));
  return {
    spell: cspell,
    forbidden: forbiddenTerms(ROOT),
    redlinks: new Set(Object.keys(redlinks as object)),
  };
}

/** What the command line asks for, or `undefined` when it does not fit the usage. */
export function parseArgs(
  argv: string[],
): { command: 'publish' | 'read'; ref: string; issue?: number; live: boolean } | undefined {
  const [command, ...rest] = argv;
  const at = rest.indexOf('--issue');
  const issue = at >= 0 ? Number(rest[at + 1]) : undefined;
  if (issue !== undefined && !(Number.isInteger(issue) && issue > 0)) return undefined;
  // The plan or issue is the one word that is neither a flag nor the value after --issue.
  const refs = rest.filter((w, i) => !w.startsWith('--') && !(at >= 0 && i === at + 1));
  if (refs.length !== 1) return undefined;
  const live = rest.includes('--live');
  if (command === 'publish') return { command, ref: refs[0], issue, live };
  if (command === 'read' && /^\d+$/.test(refs[0]) && issue === undefined && !live)
    return { command, ref: refs[0], live };
  return undefined;
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(
      'Usage: bun run question:publish <plan.yaml> [--issue N] [--live] | question:read <N>',
    );
    process.exit(1);
  }
  const checks = repoChecks();
  if (args.command === 'publish') {
    let plan: string;
    try {
      plan = readFileSync(args.ref, 'utf8');
    } catch {
      console.error(`error: cannot read the plan ${args.ref}`);
      process.exit(1);
    }
    const options = { ...args, cache: CACHE, checks, log: console.log, warn: console.error };
    if (!publishQuestion(liveGitHub(), plan, options)) process.exit(1);
  } else {
    let read: ReturnType<typeof readQuestionIssue>;
    try {
      read = readQuestionIssue(liveGitHub(), Number(args.ref), { cache: CACHE, checks });
    } catch (error) {
      if (!(error instanceof NotAQuestion)) throw error;
      console.error(`error: ${error.message}`);
      process.exit(1);
    }
    console.log(read.plan);
    for (const d of read.departures) console.error(`departs: ${d}`);
    for (const w of read.warnings) console.error(`warning: ${w}`);
    for (const p of read.problems) console.error(`error: ${p}`);
    if (read.departures.length || read.problems.length) process.exit(1);
  }
}
