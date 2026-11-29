import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { renderQuestion, type QuestionPlan } from '../src/lib/questions/question-format';
import { NotAQuestion } from './github';
import { fakeGitHub } from './github-fake';
import { parseArgs, publishQuestion, readQuestionIssue } from './question';

let dir: string;
let cache: string;
let out: string[];
let errors: string[];
const log = (line: string) => out.push(line);
const warn = (line: string) => errors.push(line);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oneiros-question-'));
  cache = join(dir, '.questions');
  out = [];
  errors = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const PLAN: QuestionPlan = {
  title: 'Does Hold fade with Vividness?',
  kind: 'open',
  area: 'Memory',
  properties: {
    page: 'memory',
    section: 'Vividness and Hold',
    raised: '29 Nov 2026, Claude Code session',
  },
  en: 'The [[Memory]] page keeps Hold fixed while Vividness fades. Whether Hold follows Vividness down is not stated.',
  zh: {
    title: '持有会随鲜明度消退吗？',
    text: '[[记忆]]页面说鲜明度消退时持有保持不变。持有是否随鲜明度下降，并未说明。',
  },
};

const yaml = (plan: unknown) => stringifyYaml(plan);

describe('publishing a question', () => {
  test('a dry run prints the issue and writes nothing', () => {
    const github = fakeGitHub({});
    expect(publishQuestion(github, yaml(PLAN), { live: false, cache, log, warn })).toBe(true);
    expect(github.writes).toEqual([]);
    expect(out[0]).toBe(PLAN.title);
    expect(out[1]).toBe('Labels: kind:open, area:memory');
    expect(out.join('\n')).toContain(renderQuestion(PLAN).body);
    expect(out.at(-1)).toBe('Dry run: would open a new question issue. Add --live to open it.');
    expect(errors).toEqual([]);
  });

  test('a live run opens the issue with its labels and pulls', () => {
    const github = fakeGitHub({});
    expect(publishQuestion(github, yaml(PLAN), { live: true, cache, log, warn })).toBe(true);
    expect(github.writes).toEqual([`create #1 "${PLAN.title}" labelled kind:open, area:memory`]);
    expect(out.slice(-2)).toEqual([
      'Opened #1.',
      'Wrote 1 question(s) and 0 milestone(s) to .questions/',
    ]);
    expect(readFileSync(join(cache, '1.md'), 'utf8')).toContain('Section: Vividness and Hold');
  });

  test('a plan with problems is never published', () => {
    const github = fakeGitHub({});
    const plan = { ...PLAN, title: 'Does Hold fade — or not?' };
    expect(publishQuestion(github, yaml(plan), { live: true, cache, log, warn })).toBe(false);
    expect(github.writes).toEqual([]);
    expect(out).toEqual([]);
    expect(errors).toEqual(['error: title, line 1: em dash in "Does Hold fade — or not?"']);
  });

  test('a plan that is not YAML is refused', () => {
    const github = fakeGitHub({});
    expect(publishQuestion(github, 'title: [', { live: true, cache, log, warn })).toBe(false);
    expect(errors[0]).toStartWith('error: the plan is not YAML');
  });

  test('warnings are printed, and do not stop the plan', () => {
    const github = fakeGitHub({});
    const plan = { ...PLAN, en: 'Does Hold fade with Vividness? This is not yet decided.' };
    expect(publishQuestion(github, yaml(plan), { live: false, cache, log, warn })).toBe(true);
    expect(errors).toEqual(['warning: en: adds nothing to the title; say what is open and why']);
  });

  test('the spell check comes from the checks it is given', () => {
    const github = fakeGitHub({});
    const checks = { spell: () => ['colour'] };
    expect(publishQuestion(github, yaml(PLAN), { live: false, cache, log, warn, checks })).toBe(
      false,
    );
    expect(errors).toEqual([
      'error: spelling: "colour" (British English; add a genuine domain word to cspell-words.txt)',
    ]);
  });
});

describe('replacing a question', () => {
  const seed = () =>
    fakeGitHub({
      issues: [
        {
          number: 7,
          title: 'Old title',
          body: 'Old body.',
          labels: ['kind:conflict', 'area:emotion', 'good first question'],
        },
        { number: 8, title: 'A theory', labels: ['kind:theory'] },
      ],
    });

  test('a dry run names what it would replace', () => {
    const github = seed();
    const options = { live: false, issue: 7, cache, log, warn };
    expect(publishQuestion(github, yaml(PLAN), options)).toBe(true);
    expect(github.writes).toEqual([]);
    expect(out.at(-1)).toBe(
      "Dry run: would replace #7's title and body and set its labels. Add --live to do it.",
    );
  });

  test('a live run replaces the title and body, sets kind and area, keeps other labels', () => {
    const github = seed();
    const options = { live: true, issue: 7, cache, log, warn };
    expect(publishQuestion(github, yaml(PLAN), options)).toBe(true);
    expect(github.writes).toEqual([
      'edit #7 title and body, labelled good first question, kind:open, area:memory',
    ]);
    const issue = github.question(7);
    expect(issue.title).toBe(PLAN.title);
    expect(issue.body).toBe(renderQuestion(PLAN).body);
    expect(out.at(-2)).toBe("Replaced #7's title and body and set its labels.");
  });

  test('labels already right are left alone', () => {
    const github = fakeGitHub({
      issues: [{ number: 7, title: 'Old', body: 'Old.', labels: ['area:memory', 'kind:open'] }],
    });
    expect(publishQuestion(github, yaml(PLAN), { live: true, issue: 7, cache, log, warn })).toBe(
      true,
    );
    expect(github.writes).toEqual(['edit #7 title and body']);
  });

  test('an issue that is not a question is refused', () => {
    const github = seed();
    expect(publishQuestion(github, yaml(PLAN), { live: true, issue: 8, cache, log, warn })).toBe(
      false,
    );
    expect(github.writes).toEqual([]);
    expect(errors).toEqual(['error: #8 is not a question issue']);
  });
});

describe('reading a question', () => {
  test('an issue in the format reads back as its plan', () => {
    const text = renderQuestion(PLAN);
    const github = fakeGitHub({ issues: [{ number: 3, ...text }] });
    const read = readQuestionIssue(github, 3, { cache });
    expect(parseYaml(read.plan)).toEqual(PLAN);
    expect(read).toMatchObject({ departures: [], problems: [], warnings: [] });
  });

  test('an issue out of the format reads with its departures', () => {
    const text = renderQuestion(PLAN);
    const body = `<!-- migrated-callout: memory#1 -->\n\n${text.body}`;
    const github = fakeGitHub({ issues: [{ number: 3, ...text, body }] });
    const read = readQuestionIssue(github, 3, { cache });
    expect(parseYaml(read.plan)).toEqual(PLAN);
    expect(read.departures).toEqual([
      ['the body differs from the format:', '- <!-- migrated-callout: memory#1 -->', '- '].join(
        '\n  ',
      ),
    ]);
  });
});

describe('the command line', () => {
  test('takes the flags in any order around the plan', () => {
    const want = { command: 'publish' as const, ref: 'plan.yaml', issue: 132, live: true };
    expect(parseArgs(['publish', 'plan.yaml', '--issue', '132', '--live'])).toEqual(want);
    expect(parseArgs(['publish', '--issue', '132', 'plan.yaml', '--live'])).toEqual(want);
    expect(parseArgs(['publish', '--live', '--issue', '132', 'plan.yaml'])).toEqual(want);
    expect(parseArgs(['publish', 'plan.yaml'])).toEqual({
      command: 'publish',
      ref: 'plan.yaml',
      issue: undefined,
      live: false,
    });
    expect(parseArgs(['read', '142'])).toEqual({ command: 'read', ref: '142', live: false });
  });

  test('refuses what does not fit the usage', () => {
    for (const argv of [
      ['publish'],
      ['publish', 'a.yaml', 'b.yaml'],
      ['publish', 'plan.yaml', '--issue'],
      ['publish', 'plan.yaml', '--issue', 'x'],
      ['read', 'plan.yaml'],
      ['read', '142', '--live'],
      ['remove', '142'],
    ])
      expect(parseArgs(argv)).toBeUndefined();
  });
});

test('reading an issue that is not a question throws NotAQuestion', () => {
  const github = fakeGitHub({
    issues: [{ number: 8, title: 'A theory', labels: ['kind:theory'] }],
  });
  expect(() => readQuestionIssue(github, 8, { cache })).toThrow(NotAQuestion);
});
