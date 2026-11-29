/**
 * Theory issues (`kind:theory`) from a plan, for the theorise and viva skills: the body is
 * written only by the theory format module, so its shape is right by construction.
 * Usage:
 *   bun run theory:publish <plan.yaml>                 dry run: the title, body and problems
 *   bun run theory:publish <plan.yaml> --live          open the issue, and comment on each
 *                                                      theory its Relations line names
 *   bun run theory:publish <plan.yaml> --issue N       dry run of replacing #N's title and body
 *   bun run theory:publish <plan.yaml> --issue N --live
 *   bun run theory:read <N | body.md>                  an issue or body as a plan, with every
 *                                                      place it departs from the format
 */
import { readFileSync } from 'node:fs';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
  parseTheory,
  renderTheory,
  type TheoryDoc,
  validateTheory,
} from '../src/lib/theories/theory-format';
import { allSources } from '../src/lib/wiki';
import { type GitHub, liveGitHub } from './github';

const LABEL = 'kind:theory';

interface PublishOptions {
  live: boolean;
  /** The theory issue to replace; a new issue when absent. */
  issue?: number;
  /** The wiki's page slugs, for checking links. */
  slugs?: ReadonlySet<string>;
  log: (line: string) => void;
  warn?: (line: string) => void;
}

const BACKLINK = {
  rivals: (n: number) => `✧#${n} is a rival of this theory.`,
  buildsOn: (n: number) => `✧#${n} builds on this theory.`,
  supersedes: (n: number) => `✧#${n} would supersede this theory.`,
} as const;

/**
 * Renders a plan's YAML and checks it: prints the title and body, and when live opens the
 * issue (or replaces an existing theory issue's title and body). False when the plan has
 * problems; nothing is written then.
 */
export function publishTheory(github: GitHub, planText: string, options: PublishOptions): boolean {
  const { live, issue, slugs, log, warn = log } = options;
  const doc = parseYaml(planText) as TheoryDoc;
  const problems = validateTheory(doc, { slugs });
  if (problems.length) {
    for (const p of problems) warn(`error: ${p}`);
    return false;
  }
  const text = renderTheory(doc);
  // The format must read back what it wrote; a failure here is a bug in the module.
  const back = parseTheory(text).problems;
  if (back.length) {
    for (const p of back) warn(`error: the rendered body does not read back: ${p}`);
    return false;
  }
  if (issue !== undefined) {
    const current = github.issueText(issue);
    if (!current.labels.includes(LABEL)) {
      warn(`error: #${issue} is not labelled ${LABEL}`);
      return false;
    }
  }
  log(text.title);
  log('');
  log(text.body);
  if (!live) {
    log(
      issue === undefined
        ? 'Dry run: would open a new theory issue. Add --live to open it.'
        : `Dry run: would replace #${issue}'s title and body. Add --live to do it.`,
    );
    return true;
  }
  if (issue !== undefined) {
    github.editIssue(issue, text);
    log(`Replaced #${issue}'s title and body.`);
    return true;
  }
  const number = github.createIssue(text, [LABEL]);
  log(`Opened #${number}.`);
  for (const key of ['rivals', 'buildsOn', 'supersedes'] as const) {
    for (const other of doc.relations[key] ?? []) {
      github.comment(other, BACKLINK[key](number));
      log(`Commented on #${other}.`);
    }
  }
  return true;
}

/** An issue or a body file read as a plan, with its departures from the format. */
export function readTheory(
  github: GitHub,
  ref: string,
  readFile = (f: string) => readFileSync(f, 'utf8'),
) {
  const text = /^\d+$/.test(ref)
    ? github.issueText(Number(ref))
    : { title: '', body: readFile(ref) };
  const { doc, problems } = parseTheory(text);
  return {
    plan: doc && stringifyYaml(doc).trim(),
    problems: doc ? [...problems, ...validateTheory(doc)] : problems,
  };
}

if (import.meta.main) {
  const [command, ref, ...flags] = process.argv.slice(2);
  const at = flags.indexOf('--issue');
  const issue = at >= 0 ? Number(flags[at + 1]) : undefined;
  if (command === 'publish' && ref && (issue === undefined || Number.isInteger(issue))) {
    const slugs = new Set(allSources().map((s) => s.slug));
    const options = {
      live: flags.includes('--live'),
      issue,
      slugs,
      log: console.log,
      warn: console.error,
    };
    if (!publishTheory(liveGitHub(), readFileSync(ref, 'utf8'), options)) process.exit(1);
  } else if (command === 'read' && ref) {
    const { plan, problems } = readTheory(liveGitHub(), ref);
    if (plan) console.log(plan);
    for (const p of problems) console.error(`departs: ${p}`);
    if (problems.length) process.exit(1);
  } else {
    console.error(
      'Usage: bun run theory:publish <plan.yaml> [--issue N] [--live] | theory:read <N | body.md>',
    );
    process.exit(1);
  }
}
