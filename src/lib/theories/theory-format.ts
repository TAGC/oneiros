/**
 * The body of a theory issue (`kind:theory`): a theory or a question map, in the shape of the
 * theorise skill's step 7 (docs/theories.md has the words). The one place that writes, reads
 * and validates it: reading a written theory gives the same theory, and the publish helper
 * (`bun run theory:publish`) writes bodies only through `renderTheory`.
 */
import { STATUSES } from '../status';
import { citationProblems, type QuoteSources } from './quotes';

/** A source line's word, and the mark written before it. */
export const MARKS = { from: '✔', stretches: '⚠', needs: '🔗', overturns: '✘' } as const;
export type Word = keyof typeof MARKS;
const WORDS = Object.keys(MARKS) as Word[];
/** The mark of an Open or of something not said yet. */
const OPEN_MARK = '❓';
/** The mark of a standing attack or an open objection. */
const ATTACK_MARK = '⚔';

/** The line beneath the first, so a bill reads at a glance. */
export const LEGEND =
  '✔ from · ⚠ stretches · 🔗 needs · ✘ overturns · ❓ open or not said · ⚔ standing attack';

/** A theory issue's title starts with this mark. */
const THEORY_MARK = '✧ ';

/** The verdicts a published theory or map can carry; a failed theory is never published. */
export const VERDICTS = [
  'passed',
  'passed with corrections',
  'passed with open objections',
  'reduced to a question',
] as const;
export type Verdict = (typeof VERDICTS)[number];

/**
 * What a rule or answer rests on: `<mark> *<word>* <source>: <text>`. The source is
 * `<page> (<status>)` or `closed #<N>`; for *needs*, `R<n>` or `✧#<issue> R<n>`.
 */
export interface SourceLine {
  word: Word;
  source: string;
  /** The quote or restatement after the colon. */
  text?: string;
}

/** What every piece of a theory can carry once a viva has struck it through. */
interface Piece {
  struck?: boolean;
}

/** A claim that held against every examiner (a question map's H1, H2 and so on). */
export interface Held extends Piece {
  claim: string;
  /** A worked case of the claim from the player's side: what it means, where the sources prove it. */
  play?: string;
  sources: SourceLine[];
}

/** A new rule (R1, R2 and so on, numbered by its place in the list). */
export interface Rule extends Piece {
  rule: string;
  /** A worked case of the rule from the player's side: what it means, where the sources prove it. */
  play?: string;
  sources: SourceLine[];
  /** Why the design is simpler with it than without. */
  why: string;
}

/** A word the theory coins because no Glossary term fits. */
export interface Term extends Piece {
  term: string;
  definition: string;
  /** Why no existing term fits. */
  why: string;
}

/** What a theory says to one open question or conflict. */
export interface Answer extends Piece {
  issue: number;
  title: string;
  answer: string;
  sources: SourceLine[];
  ticked?: boolean;
}

/** One reading of a question map (A1, A2 and so on), with its bill. */
export interface Reading extends Piece {
  name: string;
  says: string;
  /** Who proposed it: a theorycrafter, or an examiner and in which round. */
  by: string;
  play: string;
  sources: SourceLine[];
  gains?: string;
  costs: string;
  ticked?: boolean;
}

/** The author's last answer to an attack still standing. */
export interface AuthorAnswer {
  move: 'conceded' | 'rebutted';
  text: string;
}

/** An attack still standing after the last round, with its proof. */
export interface Objection {
  /** The piece it is against: `H1`, `R2`, `A1`, `#182` or a new term. */
  against?: string;
  title: string;
  /** The examiner who filed it, and when. */
  by: string;
  proof: string;
  answer: AuthorAnswer;
}

export interface Weakness {
  weakness: string;
  mitigation: string;
}

/** The designer's words on the theory, quoted bare, as the viva skill records them. */
export interface Ruling {
  words: string;
  /** Where the ruling was given. */
  where?: string;
  /** Claude's reading of it: at most two lines. */
  reading?: string[];
}

/** How the theory stands to the other open theories; all empty is Independent. */
export interface Relations {
  rivals?: number[];
  buildsOn?: number[];
  supersedes?: number[];
  note?: string;
}

export interface DefenceRound {
  reported: number;
  standing: number;
  patched: number;
  conceded: number;
  rebutted: number;
  /** Each standing attack with its proof in one line, and the answer. */
  attacks: string[];
}

export interface Defence {
  notes?: string;
  rounds: DefenceRound[];
  counterTheory?: string;
  lastWord?: string;
  /** What the theory lost or gained across the rounds. */
  tally: string;
}

/** One judge's scores, 1 to 5. */
export interface Score {
  evidence: number;
  reach: number;
  parsimony: number;
  play: number;
  theme: number;
}

export interface Judging {
  scores: Score[];
  /** Whether the judges agreed, the totals, the losers and what changed after judging. */
  notes: string;
}

interface Common {
  /** The title without the ✧ mark. */
  title: string;
  verdict: Verdict;
  /** Sentences after the verdict on the first line, such as how few earned answers are left. */
  lead?: string;
  /** In a hunch run: the designer's words, quoted exactly. */
  hunch?: string;
  relations: Relations;
  terms?: Term[];
  rules?: Rule[];
  opens?: string[];
  objections?: Objection[];
  rulings?: Ruling[];
  judgement?: string;
  defence: Defence;
  /** In an invent run only. */
  judging?: Judging;
}

export interface Theory extends Common {
  kind: 'theory';
  account: string;
  play: string;
  answers?: Answer[];
  weaknesses?: Weakness[];
}

export interface QuestionMap extends Common {
  kind: 'map';
  /** The question it maps, and what the pages do not decide. */
  maps: { issue: number; question: string };
  held?: Held[];
  readings?: Reading[];
  judgement: string;
}

export type TheoryDoc = Theory | QuestionMap;

/** An issue's title and body as GitHub holds them. */
export interface IssueText {
  title: string;
  body: string;
}

const SECTIONS = {
  theory: 'The theory',
  hunch: "The designer's words",
  writeUp: "Claude's write-up",
  play: 'How it plays',
  terms: 'New terms',
  rules: 'New rules',
  mapRules: 'Rules',
  answers: 'Answers',
  held: 'What held',
  readings: 'Candidate answers',
  judgement: "The author's closing judgement",
  opens: 'Opens',
  objections: 'Open objections',
  weaknesses: 'Weaknesses',
  rulings: 'Rulings',
} as const;

const LAST_LINE = {
  theory: 'React 👍 promising or 👎 reject, tick the answers you like, or comment to change it.',
  map: 'Tick the reading you favour, comment, or ask for a viva.',
} as const;

const SUGGESTION = "Claude's suggestion and not a decision";
const HUNCH = "the designer's hunch, written up and defended by Claude, and not a decision";
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const SCORE_KEYS = ['evidence', 'reach', 'parsimony', 'play', 'theme'] as const;
const ROUND_KEYS = ['reported', 'standing', 'patched', 'conceded', 'rebutted'] as const;
const DEFENCE_TABLE = '| Round | Reported | Standing | Patched | Conceded | Rebutted |';
const JUDGING_TABLE = '| Judge | Evidence | Reach | Parsimony | Play | Theme | Total |';
const RELATION_WORDS = [
  ['rivals', 'rival of'],
  ['buildsOn', 'builds on'],
  ['supersedes', 'would supersede'],
] as const;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const roundsText = (n: number) => `${NUMBER_WORDS[n] ?? n} round${n === 1 ? '' : 's'}`;
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const strike = (struck: boolean | undefined, text: string) => (struck ? `~~${text}~~` : text);
const box = (ticked: boolean | undefined) => (ticked ? '[x]' : '[ ]');

// ---------- Writing. ----------

function sourceLine(s: SourceLine): string {
  return `${MARKS[s.word]} *${s.word}* ${s.source}${s.text ? `: ${s.text}` : ''}`;
}

const sub = (text: string) => `  - ${text}`;
const labelled = (label: string, text: string | undefined) =>
  text === undefined ? [] : [sub(`*${label}:* ${text}`)];

function firstLine(doc: TheoryDoc): string {
  const rounds = roundsText(doc.defence.rounds.length);
  const lead = doc.lead ? ` ${doc.lead}` : '';
  const who = doc.hunch ? `from ${HUNCH}` : SUGGESTION;
  const defence = `Defence: ${doc.verdict}, after ${rounds}.${lead}`;
  if (doc.kind === 'map') {
    const { issue, question } = doc.maps;
    return `A **question map** for #${issue}, ${who}: the settled pages do not decide ${question}. ${defence}`;
  }
  return `A **theory**, ${who}. ${defence}`;
}

function relationsLine(r: Relations): string {
  const parts = RELATION_WORDS.filter(([key]) => r[key]?.length).map(
    ([key, words]) => `${words} ${list(r[key]!.map((n) => `✧#${n}`))}`,
  );
  const text = parts.length ? capital(parts.join('; ')) : 'Independent';
  return `**Relations:** ${text}.${r.note ? ` ${r.note}` : ''}`;
}

function section(name: string, lines: string[]): string {
  return `## ${name}\n\n${lines.join('\n')}`;
}

function bullets(pieces: string[][], blank = false): string[] {
  return pieces.flatMap((lines, i) => (blank && i ? ['', ...lines] : lines));
}

function heldLines(h: Held, i: number): string[] {
  return [
    `- ${strike(h.struck, `**H${i + 1}.** ${h.claim}`)}`,
    ...labelled('How it plays', h.play),
    ...h.sources.map((s) => sub(sourceLine(s))),
  ];
}

function ruleLines(r: Rule, i: number): string[] {
  return [
    `- ${strike(r.struck, `**R${i + 1}.** ${r.rule}`)}`,
    ...labelled('How it plays', r.play),
    ...r.sources.map((s) => sub(sourceLine(s))),
    ...labelled('Why', r.why),
  ];
}

function termLines(t: Term): string[] {
  return [
    `- ${strike(t.struck, `**_${t.term}_.** ${t.definition}`)}`,
    ...labelled('Why no existing term fits', t.why),
  ];
}

function answerLines(a: Answer): string[] {
  return [
    `- ${box(a.ticked)} ${strike(a.struck, `**#${a.issue}** ${a.title}`)}`,
    ...labelled('Answer', a.answer),
    ...a.sources.map((s) => sub(sourceLine(s))),
  ];
}

function readingLines(r: Reading, i: number): string[] {
  return [
    `- ${box(r.ticked)} ${strike(r.struck, `**A${i + 1}. ${r.name}.** ${r.says}`)}`,
    ...labelled('Proposed by', r.by),
    ...labelled('How it plays', r.play),
    ...r.sources.map((s) => sub(sourceLine(s))),
    ...labelled('Gains', r.gains),
    ...labelled('Costs in play', r.costs),
  ];
}

function objectionLines(o: Objection): string[] {
  const head = o.against ? `Against ${o.against}: ${o.title}` : o.title;
  return [
    `- ${ATTACK_MARK} **${head}.** *(${o.by})* ${o.proof}`,
    ...labelled(`Author, ${o.answer.move}`, o.answer.text),
  ];
}

function rulingLines(r: Ruling): string[] {
  const where = r.where ? ` *(${r.where})*` : '';
  return [
    `- "${r.words}"${where}`,
    ...(r.reading ?? []).map((l) => sub(`*Claude's reading:* ${l}`)),
  ];
}

function details(summary: string, blocks: string[]): string {
  return `<details>\n<summary>${summary}</summary>\n\n${blocks.join('\n\n')}\n\n</details>`;
}

function defenceBlock(d: Defence): string {
  const rows = d.rounds.map((r, i) => `| ${i + 1} | ${ROUND_KEYS.map((k) => r[k]).join(' | ')} |`);
  const table = [DEFENCE_TABLE, '| --- | ---: | ---: | ---: | ---: | ---: |', ...rows].join('\n');
  const rounds = d.rounds.map(
    (r, i) =>
      `**Round ${i + 1}.**${r.attacks.length ? `\n\n${r.attacks.map((a) => `- ${a}`).join('\n')}` : ''}`,
  );
  const extra = [
    d.counterTheory && `**Counter-theory.** ${d.counterTheory}`,
    d.lastWord && `**Last word.** ${d.lastWord}`,
    `**Lost and gained.** ${d.tally}`,
  ].filter((b): b is string => !!b);
  return details('Defence', [...(d.notes ? [d.notes] : []), table, ...rounds, ...extra]);
}

function judgingBlock(j: Judging): string {
  const rows = j.scores.map((s, i) => {
    const values = SCORE_KEYS.map((k) => s[k]);
    return `| ${i + 1} | ${values.join(' | ')} | ${values.reduce((a, b) => a + b, 0)} |`;
  });
  const table = [JUDGING_TABLE, '| --- | ---: | ---: | ---: | ---: | ---: | ---: |', ...rows].join(
    '\n',
  );
  return details('Judging', [table, j.notes]);
}

const quote = (text: string) =>
  text
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');
const orNone = (lines: string[]) => (lines.length ? lines : ['None.']);

/** The issue title and body for a theory or a question map. */
export function renderTheory(doc: TheoryDoc): IssueText {
  const blocks = [firstLine(doc), LEGEND, relationsLine(doc.relations)];
  const terms = bullets((doc.terms ?? []).map(termLines));
  const rules = bullets((doc.rules ?? []).map(ruleLines));
  if (doc.kind === 'theory') {
    const theory = doc.hunch
      ? `### ${SECTIONS.hunch}\n\n${quote(doc.hunch)}\n\n### ${SECTIONS.writeUp}\n\n${doc.account}`
      : doc.account;
    blocks.push(
      `## ${SECTIONS.theory}\n\n${theory}`,
      `## ${SECTIONS.play}\n\n${doc.play}`,
      section(SECTIONS.terms, orNone(terms)),
      section(SECTIONS.rules, orNone(rules)),
      section(SECTIONS.answers, bullets((doc.answers ?? []).map(answerLines))),
    );
  } else {
    if (doc.hunch) blocks.push(`## ${SECTIONS.hunch}\n\n${quote(doc.hunch)}`);
    blocks.push(section(SECTIONS.held, bullets((doc.held ?? []).map(heldLines))));
    if (terms.length) blocks.push(section(SECTIONS.terms, terms));
    blocks.push(
      section(SECTIONS.mapRules, orNone(rules)),
      section(SECTIONS.readings, bullets((doc.readings ?? []).map(readingLines), true)),
    );
  }
  const objections = bullets((doc.objections ?? []).map(objectionLines));
  if (doc.kind === 'map') {
    if (objections.length) blocks.push(section(SECTIONS.objections, objections));
    blocks.push(`## ${SECTIONS.judgement}\n\n${doc.judgement}`);
  }
  if (doc.opens?.length) {
    blocks.push(
      section(
        SECTIONS.opens,
        doc.opens.map((o) => `- ${OPEN_MARK} ${o}`),
      ),
    );
  }
  if (doc.kind === 'theory') {
    if (objections.length) blocks.push(section(SECTIONS.objections, objections));
    if (doc.weaknesses?.length) {
      const lines = doc.weaknesses.flatMap((w) => [
        `- ${w.weakness}`,
        ...labelled('Mitigation', w.mitigation),
      ]);
      blocks.push(section(SECTIONS.weaknesses, lines));
    }
    if (doc.judgement) blocks.push(`## ${SECTIONS.judgement}\n\n${doc.judgement}`);
  }
  if (doc.rulings?.length)
    blocks.push(section(SECTIONS.rulings, bullets(doc.rulings.map(rulingLines))));
  blocks.push(defenceBlock(doc.defence));
  if (doc.judging) blocks.push(judgingBlock(doc.judging));
  blocks.push(LAST_LINE[doc.kind]);
  return { title: THEORY_MARK + doc.title, body: blocks.join('\n\n') + '\n' };
}

// ---------- Reading. ----------

/** What a body yields: the theory as far as it could be read, and every line that broke it. */
export interface ParseResult {
  doc?: TheoryDoc;
  problems: string[];
}

interface Item {
  head: string;
  subs: string[];
}

/** Top-level bullets with their indented sub-bullets; anything else is a problem. */
function items(lines: string[], where: string, problems: string[]): Item[] {
  const out: Item[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.startsWith('- ')) out.push({ head: line.slice(2), subs: [] });
    else if (/^ {2}- /.test(line) && out.length) out.at(-1)!.subs.push(line.slice(4));
    else problems.push(`${where}: not a bullet of the format: "${line.trim()}"`);
  }
  return out;
}

const MARK_OF = Object.fromEntries(WORDS.map((w) => [MARKS[w], w])) as Record<string, Word>;
const SOURCE_LINE = /^(✔|⚠|🔗|✘) \*(from|stretches|needs|overturns)\* (.+)$/u;

function readSourceLine(line: string): SourceLine | undefined {
  const m = SOURCE_LINE.exec(line);
  if (!m || MARK_OF[m[1]] !== m[2]) return undefined;
  const rest = m[3];
  const colon = rest.indexOf(': ');
  return colon < 0
    ? { word: m[2] as Word, source: rest }
    : { word: m[2] as Word, source: rest.slice(0, colon), text: rest.slice(colon + 2) };
}

/** A sub-bullet `*<label>:* text`. */
const LABEL = /^\*([^*]+):\* (.*)$/;

/** Reads an item's sub-bullets into its labelled fields and source lines. */
function subsOf(item: Item, where: string, labels: string[], problems: string[]) {
  const fields: Record<string, string> = {};
  const sources: SourceLine[] = [];
  for (const s of item.subs) {
    const label = LABEL.exec(s);
    if (label && labels.includes(label[1])) {
      fields[label[1]] = label[2];
      continue;
    }
    const line = readSourceLine(s);
    if (line) sources.push(line);
    else problems.push(`${where}: not a source line or a known label: "${s}"`);
  }
  return { fields, sources };
}

function unstrike(text: string): { text: string; struck?: true } {
  const m = /^~~(.*)~~$/.exec(text);
  return m ? { text: m[1], struck: true } : { text };
}

function unbox(head: string): { text: string; ticked?: true } | undefined {
  const m = /^\[( |x)\] (.*)$/.exec(head);
  if (!m) return undefined;
  return m[1] === 'x' ? { text: m[2], ticked: true } : { text: m[2] };
}

/** Numbered pieces must count from 1 in order. */
function checkNumber(prefix: string, found: string, i: number, problems: string[]) {
  if (found !== String(i + 1))
    problems.push(`${prefix}${found} is out of order; expected ${prefix}${i + 1}`);
}

function readNumbered<T extends Piece>(
  lines: string[],
  prefix: 'H' | 'R',
  where: string,
  problems: string[],
  make: (text: string, item: Item, id: string) => T | undefined,
): T[] {
  const out: T[] = [];
  for (const item of items(lines, where, problems)) {
    const { text, struck } = unstrike(item.head);
    const m = new RegExp(String.raw`^\*\*${prefix}(\d+)\.\*\* (.*)$`).exec(text);
    if (!m) {
      problems.push(`${where}: not numbered as **${prefix}<n>.**: "${item.head}"`);
      continue;
    }
    checkNumber(prefix, m[1], out.length, problems);
    const piece = make(m[2], item, `${prefix}${m[1]}`);
    if (piece) out.push(struck ? ({ ...piece, struck } as T) : piece);
  }
  return out;
}

const PLAY = 'How it plays';
const playOf = (fields: Record<string, string>) => (fields[PLAY] ? { play: fields[PLAY] } : {});

function readRules(lines: string[], problems: string[]): Rule[] {
  return readNumbered<Rule>(lines, 'R', 'Rules', problems, (rule, item, id) => {
    const { fields, sources } = subsOf(item, id, ['Why', PLAY], problems);
    return { rule, ...playOf(fields), sources, why: fields.Why ?? '' };
  });
}

function readHeld(lines: string[], problems: string[]): Held[] {
  return readNumbered<Held>(lines, 'H', SECTIONS.held, problems, (claim, item, id) => {
    const { fields, sources } = subsOf(item, id, [PLAY], problems);
    return { claim, ...playOf(fields), sources };
  });
}

function readTerms(lines: string[], problems: string[]): Term[] {
  return items(lines, SECTIONS.terms, problems).flatMap((item) => {
    const { text, struck } = unstrike(item.head);
    const m = /^\*\*_(.+?)_\.\*\* (.*)$/.exec(text);
    if (!m) {
      problems.push(`${SECTIONS.terms}: not "**_<term>_.** <definition>": "${item.head}"`);
      return [];
    }
    const why = subsOf(item, m[1], ['Why no existing term fits'], problems).fields;
    const term: Term = {
      term: m[1],
      definition: m[2],
      why: why['Why no existing term fits'] ?? '',
    };
    return [struck ? { ...term, struck } : term];
  });
}

function readAnswers(lines: string[], problems: string[]): Answer[] {
  return items(lines, SECTIONS.answers, problems).flatMap((item) => {
    const boxed = unbox(item.head);
    const { text, struck } = unstrike(boxed?.text ?? '');
    const m = /^\*\*#(\d+)\*\* (.*)$/.exec(text);
    if (!boxed || !m) {
      problems.push(`${SECTIONS.answers}: not "[ ] **#<number>** <title>": "${item.head}"`);
      return [];
    }
    const { fields, sources } = subsOf(item, `#${m[1]}`, ['Answer'], problems);
    const answer: Answer = {
      issue: Number(m[1]),
      title: m[2],
      answer: fields.Answer ?? '',
      sources,
    };
    return [{ ...answer, ...(boxed.ticked && { ticked: true }), ...(struck && { struck }) }];
  });
}

const READING_LABELS = ['Proposed by', 'How it plays', 'Gains', 'Costs in play'];

function readReadings(lines: string[], problems: string[]): Reading[] {
  const out: Reading[] = [];
  for (const item of items(lines, SECTIONS.readings, problems)) {
    const boxed = unbox(item.head);
    const { text, struck } = unstrike(boxed?.text ?? '');
    const m = /^\*\*A(\d+)\. (.+?)\.\*\* (.*)$/.exec(text);
    if (!boxed || !m) {
      problems.push(
        `${SECTIONS.readings}: not "[ ] **A<n>. <name>.** <what it says>": "${item.head}"`,
      );
      continue;
    }
    checkNumber('A', m[1], out.length, problems);
    const { fields, sources } = subsOf(item, `A${m[1]}`, READING_LABELS, problems);
    const reading: Reading = {
      name: m[2],
      says: m[3],
      by: fields['Proposed by'] ?? '',
      play: fields['How it plays'] ?? '',
      sources,
      ...(fields.Gains !== undefined && { gains: fields.Gains }),
      costs: fields['Costs in play'] ?? '',
    };
    out.push({ ...reading, ...(boxed.ticked && { ticked: true }), ...(struck && { struck }) });
  }
  return out;
}

function readObjections(lines: string[], problems: string[]): Objection[] {
  return items(lines, SECTIONS.objections, problems).flatMap((item) => {
    const m = /^⚔ \*\*(.+?)\.\*\* \*\((.+?)\)\* (.+)$/u.exec(item.head);
    if (!m) {
      problems.push(
        `${SECTIONS.objections}: not "⚔ **<title>.** *(<by>)* <proof>": "${item.head}"`,
      );
      return [];
    }
    const against = /^Against ([^:]+): (.+)$/.exec(m[1]);
    const answers = item.subs.map((s) => /^\*Author, (conceded|rebutted):\* (.*)$/.exec(s));
    item.subs.forEach((s, i) => {
      if (!answers[i]) problems.push(`${SECTIONS.objections}: not "*Author, <move>:* …": "${s}"`);
    });
    const found = answers.find(Boolean);
    if (!found) problems.push(`${SECTIONS.objections}: no author's answer to "${m[1]}"`);
    const objection: Objection = {
      ...(against && { against: against[1] }),
      title: against ? against[2] : m[1],
      by: m[2],
      proof: m[3],
      answer: { move: (found?.[1] ?? 'conceded') as AuthorAnswer['move'], text: found?.[2] ?? '' },
    };
    return [objection];
  });
}

function readWeaknesses(lines: string[], problems: string[]): Weakness[] {
  return items(lines, SECTIONS.weaknesses, problems).map((item) => ({
    weakness: item.head,
    mitigation: subsOf(item, 'Weakness', ['Mitigation'], problems).fields.Mitigation ?? '',
  }));
}

function readOpens(lines: string[], problems: string[]): string[] {
  return items(lines, SECTIONS.opens, problems).flatMap((item) => {
    for (const s of item.subs) problems.push(`${SECTIONS.opens}: a sub-bullet: "${s}"`);
    if (item.head.startsWith(`${OPEN_MARK} `)) return [item.head.slice(OPEN_MARK.length + 1)];
    problems.push(`${SECTIONS.opens}: does not start with ${OPEN_MARK}: "${item.head}"`);
    return [];
  });
}

function readRulings(lines: string[], problems: string[]): Ruling[] {
  return items(lines, SECTIONS.rulings, problems).flatMap((item) => {
    const m = /^"(.*)"(?: \*\((.+)\)\*)?$/.exec(item.head);
    if (!m) {
      problems.push(`${SECTIONS.rulings}: not '"<the designer's words>"': "${item.head}"`);
      return [];
    }
    const reading = item.subs.flatMap((s) => {
      const r = /^\*Claude's reading:\* (.*)$/.exec(s);
      if (!r) problems.push(`${SECTIONS.rulings}: not "*Claude's reading:* …": "${s}"`);
      return r ? [r[1]] : [];
    });
    return [{ words: m[1], ...(m[2] && { where: m[2] }), ...(reading.length && { reading }) }];
  });
}

function readFirstLine(line: string, problems: string[]) {
  const who = `(${SUGGESTION}|from ${HUNCH})`;
  const defence = String.raw`Defence: (.+?), after (\w+) rounds?\.(?: (.*))?`;
  const map = new RegExp(
    String.raw`^A \*\*question map\*\* for #(\d+), ${who}: the settled pages do not decide (.+?)\. ${defence}$`,
  ).exec(line);
  const theory = map
    ? null
    : new RegExp(String.raw`^A \*\*theory\*\*, ${who}\. ${defence}$`).exec(line);
  const m = map ?? theory;
  if (!m) {
    problems.push(`first line: not the format's first line: "${line}"`);
    // Read on as best it can, so every other departure is listed too.
    if (!line.trim()) return undefined;
    const isMap = /question map/i.test(line);
    const issue = /#(\d+)/.exec(line);
    return {
      kind: isMap ? ('map' as const) : ('theory' as const),
      maps: isMap ? { issue: Number(issue?.[1] ?? 0), question: '' } : undefined,
      hunch: /hunch/i.test(line),
      verdict: (/Defence(?: verdict)?: ([^.,]+)/.exec(line)?.[1] ?? '') as Verdict,
      rounds: undefined,
      lead: undefined,
    };
  }
  const [hunch, verdict, rounds, lead] = map ? [m[2], m[4], m[5], m[6]] : [m[1], m[2], m[3], m[4]];
  if (!(VERDICTS as readonly string[]).includes(verdict))
    problems.push(`first line: unknown verdict "${verdict}"`);
  return {
    kind: map ? ('map' as const) : ('theory' as const),
    maps: map ? { issue: Number(m[1]), question: m[3] } : undefined,
    hunch: hunch !== SUGGESTION,
    verdict: verdict as Verdict,
    rounds,
    lead,
  };
}

function readRelations(line: string | undefined, problems: string[]): Relations {
  const m = /^\*\*Relations:\*\* (.*?)\.(?: (.*))?$/.exec(line ?? '');
  if (!m) {
    problems.push(`no "**Relations:** …" line after the legend`);
    return {};
  }
  const relations: Relations = {};
  if (m[1] !== 'Independent') {
    for (const part of m[1].split('; ')) {
      const found = RELATION_WORDS.find(([, words]) => part.toLowerCase().startsWith(words));
      if (!found) {
        problems.push(`Relations: not rival of, builds on or would supersede: "${part}"`);
        continue;
      }
      relations[found[0]] = [...part.matchAll(/✧#(\d+)/gu)].map((n) => Number(n[1]));
    }
  }
  if (m[2]) relations.note = m[2];
  return relations;
}

/** A `<details>` block's summary and blocks (paragraphs, tables, lists), or undefined. */
function readDetails(lines: string[]): { summary: string; inner: string[] } | undefined {
  const m = /^<summary>(.*)<\/summary>$/.exec(lines[1] ?? '');
  if (lines[0] !== '<details>' || !m || lines.at(-1) !== '</details>') return undefined;
  return { summary: m[1], inner: lines.slice(2, -1) };
}

const paragraphs = (lines: string[]) => lines.join('\n').trim();

/** The rows of a Markdown table, as numbers after the first column. */
function tableNumbers(lines: string[]): number[][] {
  return lines.slice(2).map((row) =>
    row
      .split('|')
      .slice(2, -1)
      .map((cell) => Number(cell.trim())),
  );
}

function readDefence(inner: string[], problems: string[]): Defence {
  const start = inner.indexOf(DEFENCE_TABLE);
  if (start < 0) {
    problems.push(`Defence: no table "${DEFENCE_TABLE}"`);
    return { rounds: [], tally: '' };
  }
  let end = start;
  while (inner[end]?.startsWith('|')) end++;
  const rows = tableNumbers(inner.slice(start, end));
  const rounds: DefenceRound[] = rows.map((row) => ({
    ...(Object.fromEntries(ROUND_KEYS.map((k, i) => [k, row[i]])) as Record<
      (typeof ROUND_KEYS)[number],
      number
    >),
    attacks: [],
  }));
  const defence: Defence = { rounds, tally: '' };
  const notes = paragraphs(inner.slice(0, start));
  if (notes) defence.notes = notes;
  let round: DefenceRound | undefined;
  for (const line of inner.slice(end)) {
    if (!line.trim()) continue;
    const r = /^\*\*Round (\d+)\.\*\*$/.exec(line);
    const block = /^\*\*(Counter-theory|Last word|Lost and gained)\.\*\* (.*)$/.exec(line);
    if (r) {
      round = rounds[Number(r[1]) - 1];
      if (!round) problems.push(`Defence: round ${r[1]} is not in the table`);
    } else if (block) {
      round = undefined;
      if (block[1] === 'Counter-theory') defence.counterTheory = block[2];
      else if (block[1] === 'Last word') defence.lastWord = block[2];
      else defence.tally = block[2];
    } else if (round && line.startsWith('- ')) {
      round.attacks.push(line.slice(2));
    } else {
      problems.push(`Defence: not part of the format: "${line}"`);
    }
  }
  if (!defence.tally) problems.push('Defence: no "**Lost and gained.** …" line');
  return defence;
}

function readJudging(inner: string[], problems: string[]): Judging {
  const start = inner.indexOf(JUDGING_TABLE);
  if (start < 0) {
    problems.push(`Judging: no table "${JUDGING_TABLE}"`);
    return { scores: [], notes: paragraphs(inner) };
  }
  let end = start;
  while (inner[end]?.startsWith('|')) end++;
  const scores = tableNumbers(inner.slice(start, end)).map((row) => {
    const score = Object.fromEntries(SCORE_KEYS.map((k, i) => [k, row[i]])) as unknown as Score;
    const total = SCORE_KEYS.reduce((sum, k) => sum + score[k], 0);
    if (row[5] !== total)
      problems.push(`Judging: a total of ${row[5]} for scores that sum to ${total}`);
    return score;
  });
  if (paragraphs(inner.slice(0, start))) problems.push('Judging: text before the score table');
  return { scores, notes: paragraphs(inner.slice(end)) };
}

/** Splits a body into its top-level blocks: `## ` sections, `<details>` blocks and lines. */
function splitBody(body: string) {
  const lines = body.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const sections = new Map<string, string[]>();
  const detailsBlocks: string[][] = [];
  /** Lines outside every section and block, after the first section. */
  const loose: string[] = [];
  let current: string[] | undefined;
  let seenSection = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      seenSection = true;
      current = [];
      sections.set(heading[1].trim(), current);
    } else if (line === '<details>' || line.startsWith('<details>')) {
      const end = lines.indexOf('</details>', i);
      const block = lines.slice(i, end < 0 ? lines.length : end + 1);
      // `<details><summary>X</summary>` on one line, as some bodies write it.
      const one = /^<details><summary>(.*)<\/summary>$/.exec(line);
      detailsBlocks.push(
        one ? ['<details>', `<summary>${one[1]}</summary>`, ...block.slice(1)] : block,
      );
      i += block.length - 1;
      current = undefined;
    } else if (current) {
      current.push(line);
    } else if (seenSection && line.trim() && i < lines.length - 1) {
      loose.push(line);
    }
  }
  // The last line closes the body; it may sit inside the last section.
  return { lines, sections, detailsBlocks, loose, last: lines.at(-1) };
}

/** Trailing text of a section that is not a list: the body's last line, when it falls there. */
function dropLastLine(sectionLines: string[] | undefined, last: string) {
  if (!sectionLines) return;
  while (sectionLines.length && !sectionLines.at(-1)!.trim()) sectionLines.pop();
  if (sectionLines.at(-1) === last) sectionLines.pop();
}

/** Reads a theory issue back into the theory it holds, with every departure from the format. */
export function parseTheory(issue: IssueText): ParseResult {
  const problems: string[] = [];
  if (!issue.title.startsWith(THEORY_MARK))
    problems.push(`title does not start with "${THEORY_MARK}"`);
  const title = issue.title.replace(/^✧\s*/u, '');
  const { lines, sections, detailsBlocks, loose, last } = splitBody(issue.body);
  for (const l of loose) problems.push(`outside every section: "${l}"`);
  const nonBlank = lines.filter((l) => l.trim());
  const head = readFirstLine(nonBlank[0] ?? '', problems);
  if (nonBlank[1] !== LEGEND) problems.push(`no legend line after the first line`);
  const relations = readRelations(nonBlank[2], problems);
  const looseBeforeSections = lines.slice(
    0,
    lines.findIndex((l) => l.startsWith('## ')),
  );
  const extra = looseBeforeSections.filter((l) => l.trim()).slice(3);
  for (const l of extra) problems.push(`before the first section: not part of the format: "${l}"`);
  if (!head) return { problems };

  const kind = head.kind;
  const expectedLast = LAST_LINE[kind];
  for (const s of sections.values()) dropLastLine(s, expectedLast);
  if (last !== expectedLast) problems.push(`last line is not "${expectedLast}"`);

  const known = new Set<string>(
    kind === 'theory'
      ? [
          SECTIONS.theory,
          SECTIONS.play,
          SECTIONS.terms,
          SECTIONS.rules,
          SECTIONS.answers,
          SECTIONS.opens,
          SECTIONS.objections,
          SECTIONS.weaknesses,
          SECTIONS.judgement,
          SECTIONS.rulings,
        ]
      : [
          SECTIONS.hunch,
          SECTIONS.held,
          SECTIONS.terms,
          SECTIONS.mapRules,
          SECTIONS.readings,
          SECTIONS.objections,
          SECTIONS.judgement,
          SECTIONS.opens,
          SECTIONS.rulings,
        ],
  );
  for (const name of sections.keys()) {
    if (!known.has(name)) problems.push(`unknown section "## ${name}"`);
  }
  const get = (name: string) => sections.get(name) ?? [];
  const none = (name: string) => {
    const s = get(name).filter((l) => l.trim());
    return s.length === 1 && s[0] === 'None.' ? [] : get(name);
  };
  const prose = (name: string) => {
    const text = paragraphs(get(name));
    if (/^>/m.test(text)) problems.push(`${name}: a blockquote; write plain paragraphs`);
    return text;
  };

  let defence: Defence = { rounds: [], tally: '' };
  let judging: Judging | undefined;
  for (const block of detailsBlocks) {
    const d = readDetails(block);
    if (d?.summary === 'Defence') defence = readDefence(d.inner, problems);
    else if (d?.summary === 'Judging') judging = readJudging(d.inner, problems);
    else problems.push(`a <details> block that is not Defence or Judging`);
  }
  if (!detailsBlocks.length) problems.push('no Defence section');
  const rounds = roundsText(defence.rounds.length).split(' ')[0];
  if (head.rounds !== undefined && head.rounds !== rounds) {
    problems.push(
      `first line says ${head.rounds} rounds; the Defence table has ${defence.rounds.length}`,
    );
  }

  const common = {
    title,
    verdict: head.verdict,
    ...(head.lead && { lead: head.lead }),
    relations,
  };
  const optional = <K extends string, T>(key: K, value: T[]) =>
    (value.length ? { [key]: value } : {}) as Partial<Record<K, T[]>>;
  // Each part is read once; the docs below list them in the order the body shows them.
  const opens = optional('opens', readOpens(get(SECTIONS.opens), problems));
  const objections = optional('objections', readObjections(get(SECTIONS.objections), problems));
  const tail = {
    ...optional('rulings', readRulings(get(SECTIONS.rulings), problems)),
    defence,
    ...(judging && { judging }),
  };

  if (kind === 'theory') {
    const theory = get(SECTIONS.theory);
    let account = paragraphs(theory);
    let hunch: string | undefined;
    const h = theory.indexOf(`### ${SECTIONS.hunch}`);
    const w = theory.indexOf(`### ${SECTIONS.writeUp}`);
    if (h >= 0 && w > h) {
      hunch = unquote(theory.slice(h + 1, w));
      account = paragraphs(theory.slice(w + 1));
    }
    if (head.hunch !== (hunch !== undefined)) {
      problems.push(
        head.hunch
          ? 'a hunch with no "### The designer\'s words"'
          : "the designer's words in a theory not marked as a hunch",
      );
    }
    const judgement = prose(SECTIONS.judgement);
    const doc: Theory = {
      kind,
      ...common,
      ...(hunch !== undefined && { hunch }),
      account,
      play: prose(SECTIONS.play),
      ...optional('terms', readTerms(none(SECTIONS.terms), problems)),
      ...optional('rules', readRules(none(SECTIONS.rules), problems)),
      ...optional('answers', readAnswers(get(SECTIONS.answers), problems)),
      ...opens,
      ...objections,
      ...optional('weaknesses', readWeaknesses(get(SECTIONS.weaknesses), problems)),
      ...(judgement && { judgement }),
      ...tail,
    };
    return { doc: order(doc), problems };
  }

  const hunch = sections.has(SECTIONS.hunch) ? unquote(get(SECTIONS.hunch)) : undefined;
  if (head.hunch !== (hunch !== undefined)) {
    problems.push(
      head.hunch
        ? 'a hunch with no "## The designer\'s words"'
        : "the designer's words in a map not marked as a hunch",
    );
  }
  const doc: QuestionMap = {
    kind,
    ...common,
    maps: head.maps!,
    ...(hunch !== undefined && { hunch }),
    ...optional('held', readHeld(get(SECTIONS.held), problems)),
    ...optional('terms', readTerms(get(SECTIONS.terms), problems)),
    ...optional('rules', readRules(none(SECTIONS.mapRules), problems)),
    ...optional('readings', readReadings(get(SECTIONS.readings), problems)),
    ...objections,
    judgement: prose(SECTIONS.judgement),
    ...opens,
    ...tail,
  };
  return { doc: order(doc), problems };
}

function unquote(lines: string[]): string {
  return paragraphs(lines.map((l) => l.replace(/^> ?/, '')));
}

/** Drops keys whose value is undefined, so a read theory compares equal to a written one. */
function order<T extends object>(doc: T): T {
  return Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined)) as T;
}

// ---------- Validating. ----------

/** What the validator can check against beyond the theory itself. */
export interface ValidateContext {
  /** The wiki's page slugs; links to `/oneiros/wiki/<slug>/` must name one. */
  slugs?: ReadonlySet<string>;
  /**
   * The pages and issues source lines cite: each cited page must exist with the status given,
   * and every quote on the line must be in its source word for word.
   */
  sources?: QuoteSources;
}

const STATUS = new RegExp(String.raw`\((${STATUSES.join('|')})\)$`);
const CLOSED = new RegExp(String.raw`^closed #\d+(?: \((?:${STATUSES.join('|')})\))?$`);
const NEEDS = /^(?:✧#(\d+) )?R(\d+)$/u;
const WIKI_LINK = /https:\/\/tagc\.github\.io\/oneiros\/wiki\/([^/)#\s]+)\/?/g;
const MARK_START = /^[✔⚠🔗✘❓⚔➡]/u;

/**
 * What breaks the format: a missing field or section, a source line whose source is not a
 * page with its status, a needs line naming no rule, a reading with no bill, a map rule no
 * reading needs, numbers that do not add up, an em dash. Empty when the theory is sound.
 */
export function validateTheory(doc: TheoryDoc, context: ValidateContext = {}): string[] {
  const problems: string[] = [];
  const add = (where: string, what: string) => problems.push(`${where}: ${what}`);
  // YAML reads an unquoted `a: b` as a map and `true` as a boolean: every text must be a string.
  let untyped = false;
  const isText = (where: string, value: unknown): value is string => {
    if (typeof value === 'string') return true;
    if (value !== undefined && value !== null) {
      add(where, 'must be text');
      untyped = true;
    }
    return false;
  };
  const required = (where: string, value: unknown) => {
    if (value === undefined || value === null) add(where, 'missing');
    else if (isText(where, value) && !value.trim()) add(where, 'missing');
  };
  const oneLine: [string, unknown][] = [];
  const name = (where: string, value: unknown) => {
    if (typeof value === 'string' && /[.!?]$/.test(value.trim()))
      add(where, `ends with a full stop; the format adds one`);
  };
  const text = (value: unknown) => (typeof value === 'string' ? value : '');

  required('title', doc.title);
  if (text(doc.title).startsWith('✧')) add('title', `starts with ✧; the format adds it`);
  oneLine.push(['title', doc.title], ['lead', doc.lead]);
  if (!(VERDICTS as readonly string[]).includes(doc.verdict))
    add('verdict', `"${doc.verdict}" is not one of ${VERDICTS.join(', ')}`);

  const rules = doc.rules ?? [];
  const objections = doc.objections ?? [];
  const relationNumbers = RELATION_WORDS.flatMap(([key]) => doc.relations?.[key] ?? []);
  if (new Set(relationNumbers).size !== relationNumbers.length)
    add('relations', 'a theory is named twice');
  oneLine.push(['relations note', doc.relations?.note]);

  const sourceLines = (where: string, sources: SourceLine[], needed = true) => {
    if (needed && !sources.length) add(where, 'no source lines');
    for (const s of sources) {
      const at = `${where}, ${s.word} ${s.source}`;
      if (!WORDS.includes(s.word)) add(where, `"${s.word}" is not one of ${WORDS.join(', ')}`);
      required(`${where} source`, s.source);
      oneLine.push([at, s.source], [at, s.text]);
      if (s.word === 'needs') {
        const m = NEEDS.exec(s.source ?? '');
        if (!m) add(at, 'a needs line names R<n> or ✧#<issue> R<n>');
        else if (m[1] && !doc.relations?.buildsOn?.includes(Number(m[1])))
          add(at, `✧#${m[1]} is not under "builds on" in the relations`);
        else if (!m[1] && Number(m[2]) > rules.length) add(at, `there is no R${m[2]}`);
      } else if (!STATUS.test(s.source) && !CLOSED.test(s.source)) {
        add(at, 'the source is "<page> (<status>)" or "closed #<N>"');
      } else {
        if (s.word === 'overturns' && text(s.source).endsWith('(Dogma)'))
          add(at, 'a theory that overturns a Dogma page is out');
        if (context.sources)
          for (const p of citationProblems(s.source, text(s.text), context.sources)) add(at, p);
      }
    }
  };

  rules.forEach((r, i) => {
    const at = `R${i + 1}`;
    required(at, r.rule);
    required(`${at} why`, r.why);
    oneLine.push([at, r.rule], [`${at} why`, r.why], [`${at} how it plays`, r.play]);
    sourceLines(at, r.sources);
  });
  for (const t of doc.terms ?? []) {
    const at = `term ${t.term}`;
    required('term', t.term);
    required(`${at} definition`, t.definition);
    required(`${at} why`, t.why);
    name(at, t.term ?? '');
    oneLine.push([at, t.term], [at, t.definition], [at, t.why]);
  }

  const ids = new Set<string>([
    ...rules.map((_, i) => `R${i + 1}`),
    ...(doc.terms ?? []).map((t) => t.term),
  ]);

  if (doc.kind === 'theory') {
    required('account', doc.account);
    required('play', doc.play);
    const answers = doc.answers ?? [];
    if (!answers.length) add('answers', 'a theory settles at least one question');
    const seen = new Set<number>();
    for (const a of answers) {
      const at = `#${a.issue}`;
      if (!Number.isInteger(a.issue) || a.issue < 1)
        add('answer', `"${a.issue}" is not an issue number`);
      if (seen.has(a.issue)) add(at, 'answered twice');
      seen.add(a.issue);
      ids.add(at);
      required(`${at} title`, a.title);
      required(`${at} answer`, a.answer);
      oneLine.push([at, a.title], [at, a.answer]);
      sourceLines(at, a.sources);
    }
    if (doc.verdict === 'reduced to a question')
      add('verdict', 'a theory reduced to a question is published as a question map');
    if ((doc.verdict === 'passed with open objections') !== objections.length > 0) {
      add(
        'verdict',
        objections.length
          ? 'open objections stand, so the verdict is "passed with open objections"'
          : '"passed with open objections" with no open objections',
      );
    }
    if (!objections.length && (doc.weaknesses ?? []).length < 3)
      add('weaknesses', 'at least three when no open objection stands');
    for (const w of doc.weaknesses ?? []) {
      required('weakness', w.weakness);
      required(`weakness "${w.weakness}" mitigation`, w.mitigation);
      oneLine.push(['weakness', w.weakness], ['mitigation', w.mitigation]);
    }
  } else {
    required('maps issue', doc.maps?.issue ? String(doc.maps.issue) : '');
    required('maps question', doc.maps?.question);
    oneLine.push(['maps question', doc.maps?.question]);
    if (doc.verdict !== 'reduced to a question')
      add('verdict', 'a question map is "reduced to a question"');
    required('judgement', doc.judgement);
    const held = doc.held ?? [];
    if (!held.length) add('held', 'a question map says what held');
    held.forEach((h, i) => {
      const at = `H${i + 1}`;
      ids.add(at);
      required(at, h.claim);
      oneLine.push([at, h.claim], [`${at} how it plays`, h.play]);
      sourceLines(at, h.sources);
    });
    const readings = doc.readings ?? [];
    if (readings.length < 2) add('readings', 'a question map has at least two candidate answers');
    const needed = new Set<number>();
    readings.forEach((r, i) => {
      const at = `A${i + 1}`;
      ids.add(at);
      for (const [label, value] of [
        ['name', r.name],
        ['says', r.says],
        ['proposed by', r.by],
        ['how it plays', r.play],
        ['costs in play', r.costs],
      ] as const) {
        required(`${at} ${label}`, value);
        oneLine.push([`${at} ${label}`, value]);
      }
      oneLine.push([`${at} gains`, r.gains]);
      name(at, r.name ?? '');
      sourceLines(at, r.sources);
      if (!r.sources.length) add(at, 'a candidate answer carries its bill in source lines');
      for (const s of r.sources) {
        const m = s.word === 'needs' ? NEEDS.exec(s.source) : null;
        if (m && !m[1]) needed.add(Number(m[2]));
      }
    });
    // A rule needed by a needed rule is needed too.
    for (let grew = true; grew;) {
      grew = false;
      for (const n of [...needed]) {
        for (const s of rules[n - 1]?.sources ?? []) {
          const m = s.word === 'needs' ? NEEDS.exec(s.source) : null;
          if (m && !m[1] && !needed.has(Number(m[2]))) {
            needed.add(Number(m[2]));
            grew = true;
          }
        }
      }
    }
    rules.forEach((_, i) => {
      if (!needed.has(i + 1)) add(`R${i + 1}`, 'no reading needs it; cut it or make it an Open');
    });
  }

  for (const o of objections) {
    const at = `objection "${o.title}"`;
    required('objection title', o.title);
    required(`${at} by`, o.by);
    required(`${at} proof`, o.proof);
    required(`${at} answer`, o.answer?.text);
    name(at, o.title ?? '');
    if (o.answer && !['conceded', 'rebutted'].includes(o.answer.move))
      add(at, 'the last word is conceded or rebutted');
    if (o.against && !ids.has(o.against))
      add(at, `against ${o.against}, which is not a piece of this theory`);
    oneLine.push([at, o.title], [at, o.by], [at, o.proof], [at, o.answer?.text], [at, o.against]);
  }
  for (const open of doc.opens ?? []) {
    required('open', open);
    if (MARK_START.test(open)) add(`open "${open}"`, 'starts with a mark; the format adds ❓');
    oneLine.push(['open', open]);
  }
  for (const r of doc.rulings ?? []) {
    required('ruling', r.words);
    if ((r.reading ?? []).length > 2)
      add(`ruling "${r.words}"`, "Claude's reading is at most two lines");
    oneLine.push(
      ['ruling', r.words],
      ['ruling where', r.where],
      ...(r.reading ?? []).map((l): [string, string] => ["Claude's reading", l]),
    );
  }
  if (text(doc.judgement).split(/\s+/).filter(Boolean).length > 120)
    add('judgement', 'more than 120 words');

  const d = doc.defence;
  if (!d?.rounds?.length) add('defence', 'no rounds');
  else if (d.rounds.length > 4) add('defence', 'more than four rounds');
  d?.rounds?.forEach((r, i) => {
    const at = `defence round ${i + 1}`;
    for (const k of ROUND_KEYS)
      if (!Number.isInteger(r[k]) || r[k] < 0) add(at, `${k} is not a count`);
    if (r.standing > r.reported) add(at, 'more standing than reported');
    if (r.patched + r.conceded + r.rebutted > r.standing) add(at, 'more answered than standing');
    for (const a of r.attacks ?? []) oneLine.push([at, a]);
  });
  required('defence tally', d?.tally);
  oneLine.push(
    ['defence tally', d?.tally],
    ['counter-theory', d?.counterTheory],
    ['last word', d?.lastWord],
  );

  if (doc.hunch && doc.judging) add('judging', 'a hunch run has no judges');
  if (!doc.hunch && !doc.judging) add('judging', 'an invent run publishes its Judging section');
  doc.judging?.scores?.forEach((s, i) => {
    for (const k of SCORE_KEYS)
      if (!Number.isInteger(s[k]) || s[k] < 1 || s[k] > 5)
        add(`judge ${i + 1}`, `${k} is not 1 to 5`);
  });
  if (doc.judging && !doc.judging.scores?.length) add('judging', 'no scores');
  if (doc.judging) required('judging notes', doc.judging.notes);

  for (const [where, value] of oneLine) {
    if (isText(where, value) && value.includes('\n')) add(where, 'one line only');
  }
  const theoryProse = doc.kind === 'theory' ? [doc.account, doc.play] : [];
  const prose = [...theoryProse, doc.judgement, doc.hunch, d?.notes, doc.judging?.notes];
  prose.forEach((block) => isText('text', block));
  // Rendering needs every text to be a string; report the types first.
  if (untyped) return [...new Set(problems)];
  const body = renderTheory(doc).body;
  if (body.includes('—')) add('text', 'an em dash; British English here has none');
  for (const block of prose) {
    if (block && /^(## |<\/?details>|<summary>)/m.test(block))
      add('text', 'a heading or <details> inside prose');
  }
  if (context.slugs) {
    for (const m of body.matchAll(WIKI_LINK)) {
      if (!context.slugs.has(m[1])) add('link', `no wiki page "${m[1]}"`);
    }
  }
  return [...new Set(problems)];
}
