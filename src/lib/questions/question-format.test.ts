import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { forbiddenTerms } from '../text-rules';
import { type IssueText, loadQuestions, QUESTION_CACHE, questionFrom, type Questions } from '.';
import {
  formatProblems,
  type QuestionPlan,
  readQuestion,
  renderQuestion,
  validateQuestion,
} from './question-format';

const none: Questions = { all: () => [], get: () => undefined };

const conflict: QuestionPlan = {
  title: 'Does Hold fade with Vividness?',
  kind: 'conflict',
  area: 'Memory',
  properties: {
    page: 'memory',
    section: 'Vividness and Hold',
    source: ['vision', '[[Memory]]'],
    raised: '29 Nov 2026, Claude Code session',
    related: [3, 5],
    underminedBy: [8],
  },
  context: 'The vision and the Memory page were written apart.',
  en: 'The vision says Hold fades as [[Vividness]] fades; [[Memory]] keeps Hold fixed until the memory is lost.',
  zh: {
    title: '持有会随鲜明度消退吗？',
    text: '愿景说持有随[[鲜明度]]消退；[[记忆]]则说持有在记忆失去前保持不变。',
  },
};

describe('rendering', () => {
  test('a plan renders into the body the docs describe', () => {
    expect(renderQuestion(conflict)).toEqual({
      title: 'Does Hold fade with Vividness?',
      labels: ['kind:conflict', 'area:memory'],
      body: [
        '| Property | Value |',
        '|---|---|',
        '| Page | [Memory](https://tagc.github.io/oneiros/wiki/memory/) |',
        '| Section | Vividness and Hold |',
        '| Source | vision, [[Memory]] |',
        '| Raised | 29 Nov 2026, Claude Code session |',
        '| Related | #3, #5 |',
        '| Undermined by | #8 |',
        '',
        '## Context',
        '',
        'The vision and the Memory page were written apart.',
        '',
        '## en',
        '',
        conflict.en,
        '',
        '## zh',
        '',
        '### 持有会随鲜明度消退吗？',
        '',
        conflict.zh.text,
      ].join('\n'),
    });
  });

  test('a plan with no properties or context has no table and no Context section', () => {
    const { properties: _, context: __, ...bare } = conflict;
    const body = renderQuestion({ ...bare, kind: 'open' }).body;
    expect(body.startsWith('## en\n\n')).toBe(true);
  });
});

describe('reading', () => {
  test('reading a rendered plan gives back the same plan, with no departures', () => {
    expect(readQuestion(renderQuestion(conflict))).toEqual({ plan: conflict, departures: [] });
    const { properties: _, context: __, ...bare } = conflict;
    const open: QuestionPlan = { ...bare, kind: 'open' };
    expect(readQuestion(renderQuestion(open))).toEqual({ plan: open, departures: [] });
  });

  test('a rendered plan reads as the question it describes', () => {
    const text = renderQuestion(conflict);
    const question = questionFrom({ ...text, number: 9, state: 'open', html_url: 'u' });
    expect(question).toMatchObject({
      kind: 'conflict',
      area: 'Memory',
      title: { en: conflict.title, zh: conflict.zh.title },
      text: { en: conflict.en, zh: conflict.zh.text },
      context: conflict.context,
      properties: {
        page: 'memory',
        section: 'Vividness and Hold',
        sources: ['vision', '[[Memory]]'],
        raised: '29 Nov 2026, Claude Code session',
        related: [3, 5],
      },
      underminedBy: [8],
    });
  });

  const issue = (body: string, labels = ['kind:open', 'area:memory']): IssueText => ({
    title: 'A question?',
    body,
    labels,
  });
  const sections = '## en\n\nText.\n\n## zh\n\n### 问题？\n\n文本。';

  test('text before the table, an unknown row and a stray heading are departures', () => {
    const body = [
      '<!-- migrated-callout: memory#1 -->',
      '',
      '| Property | Value |',
      '|---|---|',
      '| Raised | today |',
      '| Confidence | Notion |',
      '',
      '## en',
      '',
      'Text.',
      '',
      '## Notes',
      '',
      '## zh',
      '',
      '### 问题？',
      '',
      '文本。',
    ].join('\n');
    const { plan, departures } = readQuestion(issue(body));
    expect(plan.properties).toEqual({ raised: 'today' });
    expect(departures).toEqual([
      'property row "Confidence" is not one of Page, Section, Source, Raised, Related, Undermined by; the plan leaves it out',
      'the en section holds a heading of its own: "## Notes"',
      [
        'the body differs from the format:',
        '- <!-- migrated-callout: memory#1 -->',
        '- ',
        '- | Confidence | Notion |',
      ].join('\n  '),
    ]);
  });

  test('a Page row that is not the page link the format writes is a departure', () => {
    const body = `| Property | Value |\n|---|---|\n| Page | [Casting](https://tagc.github.io/oneiros/casting/) |\n\n${sections}`;
    const { plan, departures } = readQuestion(issue(body));
    expect(plan.properties).toEqual({ page: 'casting' });
    expect(departures).toEqual([
      [
        'the body differs from the format:',
        '+ | Page | [Casting](https://tagc.github.io/oneiros/wiki/casting/) |',
        '- | Page | [Casting](https://tagc.github.io/oneiros/casting/) |',
      ].join('\n  '),
    ]);
  });

  test('a Page row showing an old title is in the format, as long as it links the page', () => {
    const body = `| Property | Value |\n|---|---|\n| Page | [Memories](https://tagc.github.io/oneiros/wiki/memory/) |\n\n${sections}`;
    expect(readQuestion(issue(body))).toMatchObject({
      plan: { properties: { page: 'memory' } },
      departures: [],
    });
  });

  test('missing or extra labels are departures', () => {
    expect(readQuestion(issue(sections, ['kind:open', 'area:dreamy'])).departures).toEqual([
      'labels: needs one area label naming an area, has area:dreamy',
    ]);
    const { plan, departures } = readQuestion(issue(sections, ['kind:open', 'kind:conflict']));
    expect(departures).toEqual([
      'labels: needs one of kind:open or kind:conflict, has 2',
      'labels: needs one area label naming an area, has none',
    ]);
    expect('area' in plan).toBe(false);
  });
});

describe('validation', () => {
  const questions = (...numbers: number[]): Questions => {
    const list = numbers.map((n) =>
      questionFrom({
        ...renderQuestion({ ...conflict, kind: 'open', properties: { raised: 'then' } }),
        number: n,
        state: 'open',
        html_url: `https://github.com/TAGC/oneiros/issues/${n}`,
      }),
    );
    return { all: () => list, get: (n) => list.find((q) => q.number === n) };
  };
  const context = { questions: questions(3, 5, 8), forbidden: forbiddenTerms() };
  const check = (plan: unknown, extra = {}) => validateQuestion(plan, { ...context, ...extra });
  const withFields = (fields: Partial<QuestionPlan>) => ({ ...conflict, ...fields });
  const props = (fields: Record<string, unknown>) =>
    withFields({ properties: { ...conflict.properties, ...fields } as QuestionPlan['properties'] });

  test('a sound plan has no problems and no warnings', () => {
    expect(check(conflict)).toEqual({ problems: [], warnings: [] });
  });

  test('the shape: fields, kind, area, both languages and the zh title', () => {
    expect(check({ ...conflict, colour: 'red' }).problems).toEqual([
      'unknown field "colour"; a plan has title, kind, area, properties, context, en, zh',
    ]);
    expect(
      check(withFields({ kind: 'question' as never, area: 'memory' as never })).problems,
    ).toEqual([
      'kind: open or conflict',
      'area: one of Beliefs, Body, Character, Dreams, Economy, Emotion, Items, Library, Lore, Lucidity, Magic, Memory, Philosophy, Rest, Temenos, World, as written there',
    ]);
    expect(check(withFields({ en: ' ', zh: { title: '', text: '文本' } })).problems).toEqual([
      'en: required, the question as the English box shows it',
      'zh.title: required, the Chinese title',
    ]);
  });

  test('the property rows are known and well formed', () => {
    expect(check(props({ confidence: 'Notion' })).problems).toEqual([
      'properties: unknown row "confidence"; the rows are page, section, source, raised, related, underminedBy',
    ]);
    expect(check(props({ related: ['#3'], underminedBy: [8, 8] })).problems).toEqual([
      'properties.related: a list of issue numbers',
      'properties.underminedBy: names an issue twice',
    ]);
    expect(check(props({ section: 'Hold | Vividness' })).problems).toEqual([
      'properties.section: one line, without "|", which would split the table',
    ]);
  });

  test('the page is an English page slug, and the section a heading on it', () => {
    expect(check(props({ page: 'Memory light' })).problems).toEqual([
      "properties.page: write the page's slug, memory-light, not its name",
    ]);
    expect(check(props({ page: 'no-such-page' })).problems[0]).toBe(
      'properties.page: no English page has the slug "no-such-page"',
    );
    expect(check(props({ section: 'Fading' })).problems).toEqual([
      'properties.section: memory has no section "Fading"',
    ]);
  });

  test('a conflict needs two sources, each a page or a listed source', () => {
    expect(check(props({ source: ['vision'] })).problems).toEqual([
      'a conflict needs at least two sources; the Source row names 1',
    ]);
    expect(check(props({ source: ['vision', 'rumour mill'] })).problems).toEqual([
      'Source "rumour mill" is neither a wiki link nor one of: vision, sheet',
    ]);
  });

  test('related and undermined by name question issues, never the issue itself', () => {
    const found = check(props({ related: [3, 4], underminedBy: [9] }));
    expect(found.problems).toEqual(['Undermined by names #9, which is not a question issue']);
    expect(found.warnings).toEqual(['related: #4 is not a question issue']);
    expect(check(conflict, { number: 5 }).problems).toEqual([
      'properties: #5 names the issue itself',
    ]);
  });

  test('English text has no em dashes or spaced en dashes', () => {
    expect(check(withFields({ title: 'Does Hold fade — or stay?' })).problems).toEqual([
      'title, line 1: em dash in "Does Hold fade — or stay?"',
    ]);
    expect(check(withFields({ context: 'One.\nTwo – three.' })).problems).toEqual([
      'context, line 2: spaced en dash used as a dash in "Two – three."',
    ]);
  });

  test('Chinese text follows the term list', () => {
    expect(
      check(withFields({ zh: { ...conflict.zh, text: `${conflict.zh.text}梦者醒来。` } })).problems,
    ).toEqual(['zh.text, line 1: 梦者: use 做梦者 (the Dreamer (hardest call 4))']);
  });

  test('wiki links resolve, red links only when allowed', () => {
    const plan = withFields({ en: `${conflict.en} See [[Damage]] and [[Memory#Fading]].` });
    expect(check(plan).problems).toEqual([
      'en: wiki link [[Damage]] names no page',
      'en: wiki link [[Memory#Fading]]: memory has no section "Fading"',
    ]);
    expect(check(plan, { redlinks: new Set(['damage']) }).problems).toEqual([
      'en: wiki link [[Memory#Fading]]: memory has no section "Fading"',
    ]);
    expect(
      check(withFields({ en: `${conflict.en} [[#Where memories come from]]` })).problems,
    ).toEqual([]);
  });

  test('a stray level-2 heading in the text is a problem', () => {
    expect(check(withFields({ context: 'One.\n\n## en\n\nTwo.' })).problems).toEqual([
      'context: a "## " heading would split the body: "## en"',
    ]);
  });

  test('the spell check runs over the English text', () => {
    const spell = (markdown: string) => (markdown.includes('apart') ? ['apart'] : []);
    expect(check(conflict, { spell }).problems).toEqual([
      'spelling: "apart" (British English; add a genuine domain word to cspell-words.txt)',
    ]);
  });

  test('edit history in the box text is a warning', () => {
    const plan = withFields({ en: `${conflict.en} The Hold row is dropped until then.` });
    expect(check(plan)).toEqual({
      problems: [],
      warnings: [
        'en, line 1: edit history "row is dropped"; the box shows on a page, which states the current design',
      ],
    });
  });

  test('English text that only restates the title is a warning', () => {
    const plan = withFields({ en: 'Does Hold fade with Vividness? This is not yet decided.' });
    expect(check(plan).warnings).toEqual([
      'en: adds nothing to the title; say what is open and why',
    ]);
  });

  test('no page and no raised row are warnings', () => {
    const { properties: _, ...bare } = conflict;
    expect(validateQuestion({ ...bare, kind: 'open' }, { questions: none }).warnings).toEqual([
      'no page: fine for a decision issue, but a question with a marker needs one',
      'no raised row: say when and where it was raised',
    ]);
  });
});

describe('the format check', () => {
  const pulled = (number: number, issue: IssueText) =>
    questionFrom({ ...issue, number, state: 'open', html_url: `u/${number}` });
  const list = (...qs: ReturnType<typeof pulled>[]): Questions => ({
    all: () => qs,
    get: (n) => qs.find((q) => q.number === n),
  });

  test('a question in the format passes, and one out of it fails once per departure', () => {
    const good = pulled(1, renderQuestion(conflict));
    const text = renderQuestion(conflict);
    const bad = pulled(2, { ...text, body: `<!-- migrated -->\n\n${text.body}` });
    const problems = formatProblems(list(good, bad));
    expect(problems.map((p) => p.where)).toEqual(['u/2']);
    expect(problems[0].message).toStartWith(
      'the body differs from the format:\n  - <!-- migrated -->',
    );
    expect(problems[0].message).toEndWith(
      'Put it in the format: `bun run question:read 2`, then `bun run question:publish <plan.yaml> --issue 2 --live`.',
    );
  });

  test('a question pulled without its issue is skipped', () => {
    const { issue: _, ...bare } = pulled(1, { ...renderQuestion(conflict), body: 'junk' });
    expect(formatProblems(list(bare))).toEqual([]);
  });
});

describe('the question cache', () => {
  const dir = join(process.cwd(), QUESTION_CACHE);
  const questions = loadQuestions(dir);
  const pulled = questions.all().filter((q) => q.issue);
  const redlinks = new Set(
    Object.keys(JSON.parse(readFileSync('src/data/redlinks.json', 'utf8')) as object),
  );
  const forbidden = forbiddenTerms();

  // Departures are `bun run check`'s to report; here every issue must read as a sound plan.
  test.skipIf(!pulled.length)('every cached question reads as a plan without problems', () => {
    const found: string[] = [];
    for (const q of pulled) {
      const { plan } = readQuestion(q.issue!);
      const { problems } = validateQuestion(plan, {
        questions,
        number: q.number,
        redlinks,
        forbidden,
      });
      found.push(...problems.map((p) => `#${q.number}: ${p}`));
      expect(readQuestion(renderQuestion(plan))).toEqual({ plan, departures: [] });
    }
    expect(found).toEqual([]);
  });
});
