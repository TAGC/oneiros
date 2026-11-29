/**
 * The body of a question issue (`kind:open` or `kind:conflict`), in the shape
 * `docs/open-questions.md` gives: the English property table, an optional Context section, the
 * `## en` question and the `## zh` section with its Chinese title. The one place that writes,
 * reads and validates it: reading a written question gives the same question, and the publish
 * helper (`bun run question:publish`) writes bodies only through `renderQuestion`.
 */
import GithubSlugger from 'github-slugger';
import { DEFAULT_LOCALE, type Locale } from '../../i18n/locale';
import { AREAS } from '../areas';
import { SITE, slugify, wikiUrl } from '../site';
import { dashHits, editHistoryHits, type ForbiddenTerm, forbiddenHits } from '../text-rules';
import { type CalloutKind, parseWikiLink, resolve, sourceBySlug, WIKI_LINK } from '../wiki';
import {
  type Area,
  type IssueText,
  type PulledIssue,
  type Question,
  type Questions,
  questionFrom,
  splitSections,
  tableRows,
} from '.';
import { issueProblems, type Problem } from './problems';

/** A question as a plan: what the publish helper reads from YAML and renders into an issue. */
export interface QuestionPlan {
  /** The English title, which is the issue title. */
  title: string;
  kind: CalloutKind;
  /** One of the areas in `src/lib/areas.ts`, as written there, such as `Memory`. */
  area: Area;
  properties?: PlanProperties;
  /** Free-form English discussion that led to the question. */
  context?: string;
  /** The question as the English box shows it. */
  en: string;
  zh: { title: string; text: string };
}

/** The property table's rows; every one is optional. */
export interface PlanProperties {
  /** The slug of the English page that holds the question's marker, such as `potions`. */
  page?: string;
  /** The section of that page. */
  section?: string;
  /** Where the question comes from: names or `[[wiki links]]`. */
  source?: string[];
  /** When and where the question was raised. */
  raised?: string;
  related?: number[];
  underminedBy?: number[];
}

/** The property rows, in the order the table holds them, with each one's name in the plan. */
const ROWS = [
  ['page', 'Page'],
  ['section', 'Section'],
  ['source', 'Source'],
  ['raised', 'Raised'],
  ['related', 'Related'],
  ['underminedBy', 'Undermined by'],
] as const satisfies readonly [keyof PlanProperties, string][];
const ROW_NAMES: readonly string[] = ROWS.map(([, name]) => name);
const PLAN_KEYS = ['title', 'kind', 'area', 'properties', 'context', 'en', 'zh'];
const KINDS: readonly CalloutKind[] = ['open', 'conflict'];
const SECTIONS = ['Context', 'en', 'zh'];
const TABLE_HEAD = ['| Property | Value |', '|---|---|'];
const KIND_LABEL = /^kind:(open|conflict)$/;

/** The Page row's link: the English page's title and its address on the site. */
function pageCell(slug: string): string {
  return `[${sourceBySlug(slug)?.title ?? slug}](${SITE}${wikiUrl(slug)})`;
}

const refs = (ns: number[] | undefined) => (ns?.length ? ns.map((n) => `#${n}`).join(', ') : '');

/** The issue a plan makes: its title, body and labels. */
export function renderQuestion(plan: QuestionPlan): IssueText {
  const p = plan.properties ?? {};
  const values: Record<keyof PlanProperties, string> = {
    page: p.page ? pageCell(p.page) : '',
    section: p.section?.trim() ?? '',
    source: (p.source ?? []).map((s) => s.trim()).join(', '),
    raised: p.raised?.trim() ?? '',
    related: refs(p.related),
    underminedBy: refs(p.underminedBy),
  };
  const rows = ROWS.filter(([key]) => values[key]).map(
    ([key, name]) => `| ${name} | ${values[key]} |`,
  );
  const parts: string[] = [];
  if (rows.length) parts.push([...TABLE_HEAD, ...rows].join('\n'));
  if (plan.context?.trim()) parts.push(`## Context\n\n${plan.context.trim()}`);
  parts.push(`## en\n\n${plan.en.trim()}`);
  parts.push(`## zh\n\n### ${plan.zh.title.trim()}\n\n${plan.zh.text.trim()}`);
  return {
    title: plan.title.trim(),
    body: parts.join('\n\n'),
    labels: [`kind:${plan.kind}`, ...(plan.area ? [`area:${slugify(plan.area)}`] : [])],
  };
}

/** An issue's text as the question model reads it. */
function modelOf(issue: IssueText, number = 0, url = ''): Question {
  const pulled: PulledIssue = { ...issue, number, state: 'open', html_url: url };
  return questionFrom(pulled);
}

/** A question model as a plan, leaving out what it does not hold. */
function planOf(question: Question, kind: CalloutKind, area: Area | undefined): QuestionPlan {
  const { page, section, sources, raised, related } = question.properties;
  const properties: PlanProperties = {};
  if (page) properties.page = page;
  if (section) properties.section = section;
  if (sources?.length) properties.source = sources;
  if (raised) properties.raised = raised;
  if (related?.length) properties.related = related;
  if (question.underminedBy.length) properties.underminedBy = question.underminedBy;
  const plan = { title: question.title.en ?? '', kind } as QuestionPlan;
  if (area) plan.area = area;
  if (Object.keys(properties).length) plan.properties = properties;
  if (question.context) plan.context = question.context;
  plan.en = question.text.en ?? '';
  plan.zh = { title: question.title.zh ?? '', text: question.text.zh ?? '' };
  return plan;
}

/**
 * The lines of `after` that `before` lacks and the other way round, as `-` and `+` lines.
 * Lines count as the same when their `key` is.
 */
function lineDiff(
  before: string[],
  after: string[],
  key: (line: string) => string,
  max = 8,
): string[] {
  const a = before.map(key);
  const b = after.map(key);
  const n = before.length;
  const m = after.length;
  const common: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < m && (i === n || common[i][j + 1] >= common[i + 1][j])) {
      out.push(`+ ${after[j++]}`);
    } else {
      out.push(`- ${before[i++]}`);
    }
  }
  return out.length > max ? [...out.slice(0, max), `(and ${out.length - max} more)`] : out;
}

const lines = (text: string) => text.replace(/\r\n?/g, '\n').trim().split('\n');

/**
 * A Page row with its link text left out: the row is in the format when it links the right
 * address, whatever title it shows, so retitling a page leaves its questions in the format.
 */
const PAGE_ROW = /^\| Page \| \[[^\]]*\](\([^)]*\)) \|$/;
const withoutPageTitle = (line: string) => line.replace(PAGE_ROW, '| Page | []$1 |');

/** Level-2 headings in a section's text, outside code fences: they would split the body. */
function strayHeadings(text: string): string[] {
  let fence = false;
  return lines(text).filter((line) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    return !fence && /^##\s/.test(line);
  });
}

export interface ReadResult {
  plan: QuestionPlan;
  /** Each place the issue departs from the format; a body in the format has none. */
  departures: string[];
}

/** An issue read as a plan, with every place it departs from the format. */
export function readQuestion(issue: IssueText): ReadResult {
  const departures: string[] = [];
  const kinds = issue.labels.flatMap((l) => KIND_LABEL.exec(l)?.[1] ?? []) as CalloutKind[];
  if (kinds.length !== 1)
    departures.push(`labels: needs one of kind:open or kind:conflict, has ${kinds.length}`);
  const areaLabels = issue.labels.filter((l) => l.startsWith('area:'));
  const area = AREAS.find((a) => areaLabels.length === 1 && `area:${slugify(a)}` === areaLabels[0]);
  if (!area)
    departures.push(
      `labels: needs one area label naming an area, has ${areaLabels.join(', ') || 'none'}`,
    );

  const { lead, sections } = splitSections(issue.body, 2, SECTIONS);
  for (const name of Object.keys(tableRows(lead))) {
    if (!ROW_NAMES.some((row) => row.toLowerCase() === name.toLowerCase()))
      departures.push(
        `property row "${name}" is not one of ${ROW_NAMES.join(', ')}; the plan leaves it out`,
      );
  }
  for (const [name, text] of Object.entries(sections)) {
    for (const heading of strayHeadings(text))
      departures.push(`the ${name} section holds a heading of its own: "${heading}"`);
  }

  const plan = planOf(modelOf(issue), kinds[0] ?? 'open', area);
  const diff = lineDiff(lines(issue.body), lines(renderQuestion(plan).body), withoutPageTitle);
  if (diff.length) departures.push(['the body differs from the format:', ...diff].join('\n  '));
  if (issue.title !== issue.title.trim()) departures.push('the title has space around it');
  return { plan, departures };
}

/**
 * Every question whose issue departs from the format, once per departure, for
 * `bun run check`. A question pulled without its issue body is skipped.
 */
export function formatProblems(questions: Questions): Problem[] {
  return questions.all().flatMap((q) =>
    q.issue
      ? readQuestion(q.issue).departures.map((message) => ({
          where: q.url,
          message: `${message}\n  Put it in the format: \`bun run question:read ${q.number}\`, then \`bun run question:publish <plan.yaml> --issue ${q.number} --live\`.`,
        }))
      : [],
  );
}

// ---------------------------------------------------------------- validation

/** What validating a plan needs beyond the plan. */
export interface ValidateContext {
  /** The question cache, to check the issues a plan names and to run the issue checks. */
  questions: Questions;
  /** The issue the plan replaces, when it replaces one. */
  number?: number;
  /** Superseded Chinese renderings; the Chinese text is not checked without them. */
  forbidden?: ForbiddenTerm[];
  /** Slugs a wiki link may name without a page (`src/data/redlinks.json`). */
  redlinks?: ReadonlySet<string>;
  /** The words a spell check does not know in some English Markdown; skipped when absent. */
  spell?: (markdown: string) => string[];
}

export interface Findings {
  /** Anything that stops the plan being published. */
  problems: string[];
  /** Worth a look, but no reason to refuse the plan. */
  warnings: string[];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isNumbers = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((n) => Number.isInteger(n) && n > 0);

/** The ids a page's headings get on the site, as `remark-wiki` gives them. */
function headingIds(body: string): Set<string> {
  const slugger = new GithubSlugger();
  const ids = new Set<string>();
  let fence = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const text = heading[1]
      .replace(WIKI_LINK, (_, inner: string) => parseWikiLink(inner).label)
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`]/g, '');
    ids.add(slugger.slug(text));
  }
  return ids;
}

/** Whether a page in a locale (or the English page it falls back to) has a section. */
function hasSection(slug: string, section: string, locale: Locale): boolean {
  const page = sourceBySlug(slug, locale) ?? sourceBySlug(slug);
  return !!page && headingIds(page.body).has(new GithubSlugger().slug(section));
}

/** Every wiki link in a text that leads nowhere: no page, or no such section on it. */
function brokenLinks(
  text: string,
  locale: Locale,
  page: string | undefined,
  redlinks: ReadonlySet<string>,
): string[] {
  const broken: string[] = [];
  for (const [link, inner] of text.matchAll(WIKI_LINK)) {
    const { target, section } = parseWikiLink(inner);
    const found = target ? resolve(target, locale) : undefined;
    const slug = found ? found.slug : page;
    if (found && !found.exists) {
      if (!redlinks.has(found.slug)) broken.push(`${link} names no page`);
    } else if (!slug) {
      broken.push(`${link} links to a section, but the plan has no page`);
    } else if (section && !hasSection(slug, section, found?.locale ?? locale)) {
      broken.push(`${link}: ${slug} has no section "${section}"`);
    }
  }
  return broken;
}

/**
 * Words that say only where a question stands, which a restatement of the title adds:
 * "is open", "not yet set", "the designer has not confirmed".
 */
const FILLER = new Set(
  (
    'the and but for nor not yet are was were has have had been being its it this that these ' +
    'those there their them they which what who whom whose how why when where whether does ' +
    'did can could should would will shall may might must any all each some one also only ' +
    'still now then than with from into onto upon about over under again same such other ' +
    'more most very just open opens unset set decided undecided confirmed unconfirmed ' +
    'designer question questions clear unclear known unknown stated said say says settled ' +
    'unsettled agreed chosen picked answered named left asked ask asks'
  ).split(' '),
);

function contentWords(text: string): Set<string> {
  const plain = text
    .replace(WIKI_LINK, (_, inner: string) => parseWikiLink(inner).label)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase();
  const words = plain.match(/[a-z][a-z'-]*/g) ?? [];
  return new Set(
    words.map((w) => w.replace(/'s$/, '')).filter((w) => w.length > 2 && !FILLER.has(w)),
  );
}

/** At least this many new words, or the English text only restates the title. */
const MIN_NEW_WORDS = 3;

/** The English text's words that are neither in the title nor status filler. */
function newWords(title: string, en: string): string[] {
  const known = contentWords(title);
  // A plural or singular of a title word is no new word.
  const same = (w: string) => known.has(w) || known.has(`${w}s`) || known.has(w.replace(/s$/, ''));
  return [...contentWords(en)].filter((w) => !same(w));
}

/** Every line of a text with the check's message for each hit. */
function lineHits(text: string, where: string, hits: (line: string) => string[]): string[] {
  return lines(text).flatMap((line, i) => hits(line).map((m) => `${where}, line ${i + 1}: ${m}`));
}

const around = (line: string, at: number, length: number) =>
  `"${line.slice(Math.max(0, at - 20), at + length + 20).trim()}"`;

/** The shape of a plan read from YAML: its fields, their types and the property rows. */
function shapeProblems(input: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(input))
    if (!PLAN_KEYS.includes(key))
      problems.push(`unknown field "${key}"; a plan has ${PLAN_KEYS.join(', ')}`);
  if (!isText(input.title)) problems.push('title: required');
  else if (input.title.includes('\n')) problems.push('title: one line');
  if (!KINDS.includes(input.kind as CalloutKind)) problems.push('kind: open or conflict');
  if (!AREAS.includes(input.area as Area))
    problems.push(`area: one of ${AREAS.join(', ')}, as written there`);
  if (input.context !== undefined && typeof input.context !== 'string')
    problems.push('context: text');
  if (!isText(input.en)) problems.push('en: required, the question as the English box shows it');
  const zh = input.zh as Record<string, unknown> | undefined;
  if (!zh || typeof zh !== 'object') problems.push('zh: required, with title and text');
  else {
    for (const key of Object.keys(zh))
      if (key !== 'title' && key !== 'text') problems.push(`zh: unknown field "${key}"`);
    if (!isText(zh.title)) problems.push('zh.title: required, the Chinese title');
    else if (zh.title.includes('\n')) problems.push('zh.title: one line');
    if (!isText(zh.text)) problems.push('zh.text: required, the question in Chinese');
  }
  const props = input.properties;
  if (props === undefined) return problems;
  if (typeof props !== 'object' || props === null || Array.isArray(props)) {
    problems.push('properties: a map of property rows');
    return problems;
  }
  const keys = ROWS.map(([key]) => key as string);
  for (const [key, value] of Object.entries(props)) {
    if (!keys.includes(key)) {
      problems.push(`properties: unknown row "${key}"; the rows are ${keys.join(', ')}`);
      continue;
    }
    const cells = key === 'source' && Array.isArray(value) ? value : [value];
    if (key === 'related' || key === 'underminedBy') {
      if (!isNumbers(value) || !value.length)
        problems.push(`properties.${key}: a list of issue numbers`);
      else if (new Set(value).size !== value.length)
        problems.push(`properties.${key}: names an issue twice`);
    } else if (key === 'source' && (!Array.isArray(value) || !value.every(isText))) {
      problems.push('properties.source: a list of sources, each a name or a [[wiki link]]');
    } else if (!cells.every(isText)) {
      problems.push(`properties.${key}: text`);
    } else if (cells.some((c) => /[|\n]/.test(c as string))) {
      problems.push(`properties.${key}: one line, without "|", which would split the table`);
    }
  }
  return problems;
}

/** Problems and warnings in a plan, as read from YAML. A plan with no problems can be published. */
export function validateQuestion(input: unknown, context: ValidateContext): Findings {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return { problems: ['the plan is not a map of fields'], warnings: [] };
  const problems = shapeProblems(input as Record<string, unknown>);
  const warnings: string[] = [];
  if (problems.length) return { problems, warnings };
  const plan = input as QuestionPlan;
  const p = plan.properties ?? {};
  const self = context.number;

  // The property rows.
  if (p.page !== undefined && !sourceBySlug(p.page)) {
    const named = resolve(p.page);
    problems.push(
      named.exists
        ? `properties.page: write the page's slug, ${named.slug}, not its name`
        : `properties.page: no English page has the slug "${p.page}"`,
    );
  } else if (p.page === undefined) {
    warnings.push('no page: fine for a decision issue, but a question with a marker needs one');
  }
  if (p.section !== undefined && p.page === undefined)
    problems.push('properties.section: needs a page');
  else if (p.section !== undefined && p.page && sourceBySlug(p.page)) {
    if (!hasSection(p.page, p.section, DEFAULT_LOCALE))
      problems.push(`properties.section: ${p.page} has no section "${p.section}"`);
  }
  if (p.raised === undefined) warnings.push('no raised row: say when and where it was raised');
  for (const n of [...(p.related ?? []), ...(p.underminedBy ?? [])])
    if (n === self) problems.push(`properties: #${n} names the issue itself`);
  for (const n of p.related ?? [])
    if (!context.questions.get(n)) warnings.push(`related: #${n} is not a question issue`);

  // The issue checks of `bun run check`, on the issue this plan makes.
  const url = 'plan';
  const model = modelOf(renderQuestion(plan), self ?? 0, url);
  const others = context.questions.all().filter((q) => q.number !== self);
  const byNumber = new Map([...others, model].map((q) => [q.number, q] as const));
  const all = [...byNumber.values()];
  const checked = issueProblems({ all: () => all, get: (n) => byNumber.get(n) });
  problems.push(...checked.filter((c) => c.where === url).map((c) => c.message));

  // The text.
  const english = [
    ['title', plan.title],
    ['section', p.section ?? ''],
    ['raised', p.raised ?? ''],
    ['context', plan.context ?? ''],
    ['en', plan.en],
  ] as const;
  for (const [where, text] of english)
    problems.push(
      ...lineHits(text, where, (line) =>
        dashHits(line).map((h) => `${h.what} in ${around(line, h.index, 1)}`),
      ),
    );
  const box = [
    ['en', plan.en, 'en'],
    ['zh.text', plan.zh.text, 'zh'],
  ] as const;
  for (const [where, text, locale] of box)
    warnings.push(
      ...lineHits(text, where, (line) =>
        editHistoryHits(line, locale).map(
          (h) =>
            `edit history "${h.match}"; the box shows on a page, which states the current design`,
        ),
      ),
    );
  if (context.forbidden) {
    for (const [where, text] of [
      ['zh.title', plan.zh.title],
      ['zh.text', plan.zh.text],
    ] as const)
      problems.push(
        ...lineHits(text, where, (line) =>
          forbiddenHits(line, context.forbidden!).map(
            (h) =>
              `${h.match}: use ${h.entry.preferred}${h.entry.note ? ` (${h.entry.note})` : ''}`,
          ),
        ),
      );
  }
  for (const [where, text] of [
    ['context', plan.context ?? ''],
    ['en', plan.en],
    ['zh.text', plan.zh.text],
  ] as const) {
    for (const line of strayHeadings(text))
      problems.push(`${where}: a "## " heading would split the body: "${line}"`);
  }
  const redlinks = context.redlinks ?? new Set<string>();
  const linked = [
    ['context', plan.context ?? '', 'en'],
    ['en', plan.en, 'en'],
    ['zh.text', plan.zh.text, 'zh'],
  ] as const;
  for (const [where, text, locale] of linked)
    problems.push(
      ...brokenLinks(text, locale, p.page, redlinks).map((b) => `${where}: wiki link ${b}`),
    );
  if (context.spell) {
    const markdown = english.map(([, text]) => text).join('\n\n');
    for (const word of context.spell(markdown))
      problems.push(
        `spelling: "${word}" (British English; add a genuine domain word to cspell-words.txt)`,
      );
  }
  const added = newWords(plan.title, plan.en);
  if (added.length < MIN_NEW_WORDS)
    warnings.push(
      `en: adds ${added.length ? `only ${added.join(', ')}` : 'nothing'} to the title; say what is open and why`,
    );
  return { problems, warnings };
}
