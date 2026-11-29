// Runs the page script under a minimal DOM stub, with no server: the pieces as the server reads
// them (pieces.ts), the sky the Shelf draws on (sky.ts), a viva through every move, free play from
// every point of it, the desk's keys, the Shelf, and the live and canned replies.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chartQuestions } from '../../src/astrolabe/chart';
import { layoutSky } from '../../src/astrolabe/sky';
import { type Question, questionGraph } from '../../src/lib/questions';
import type { IssueText } from '../../src/lib/theories/theory-format';
import { type PageIssue, type PageLine, type PagePiece, readFixture, readIssue } from './pieces';
import { SKY_WIDTH, skyFrom } from './sky';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('./index.html');
const src = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1];

type Piece = PagePiece & {
  group?: string | null;
  missing?: string | null;
  status: string;
  confidence?: string | null;
  wasStale?: boolean;
  broughtBy?: string;
  knocked?: PageLine[];
  ruling?: string | null;
  /** Claude's pick, which the page shows beside the moves; never the designer's. */
  pick?: { text: string; conf?: string | null };
};
interface Aim {
  label: string;
  text: string;
  line?: number;
}
interface Entry {
  who: string;
  kind: string;
  piece?: string | null;
  move?: string;
  /** A reply to Claude: the time of the answer it replies to. */
  to?: string;
  /** Claude's answer that a later answer corrected, at that answer's time. */
  correctedAt?: string;
  /** Claude's answer began "Corrected.". */
  corrected?: boolean;
  /** The page's own note in Claude's voice, not an answer. */
  note?: boolean;
  /** An offer's statement, by its number and its wording when offered. */
  n?: number;
  from?: string;
  words?: string;
  aim?: Aim | null;
  lines?: string[];
  t?: string;
}
interface State {
  pieces: Piece[];
  cur: number;
  done: boolean;
  challenged: string | null;
  aim: Aim | null;
  afterRound: boolean;
  thread: Entry[];
  waiting: boolean;
  /** The open slip: its move, and the offer it was opened from. */
  slip: { move: string; offer?: Entry } | null;
  draft: string;
  /** The hollow words a send stopped on. */
  warn: string | null;
  accepting: { conf: string | null } | null;
  /** The ruler held to evidence lines, for a correction after a challenge. */
  arm: boolean;
  view: number | null;
  log: { piece: string; move: string; words: string | null; aim?: string }[];
  /** The reply slip: the Claude entry it answers. */
  reply: { to: Entry } | null;
  /** Every applied event, as the sitting log keeps it, and the undone ones, the last on top. */
  events: Event[];
  redo: Event[];
}
/** One event of the sitting log: a move or a reply to Claude, with Claude's lines. */
interface Event {
  piece: string;
  move: string;
  words: string;
  conf: string | null;
  aim: Aim | null;
  t: string;
  lines: string[];
  /** On a reply: the time of the answer it answers. */
  to?: string;
}
/** An issue as the server sends it to the page. */
type Issue = PageIssue & {
  ref: string;
  number: number | null;
  title: string;
  url: string | null;
  fixture: boolean;
  state?: string;
  stateReason?: string | null;
  comments?: string[];
};
type Fetch = (
  url: string,
  init?: { body?: string; headers?: Record<string, string> },
) => Promise<{ json(): Promise<unknown> }>;
interface Page {
  load(issue: Issue): void;
  reset(): void;
  restart(): void;
  resume(moves: unknown[]): void;
  resumeOrRestart(): Promise<unknown>;
  go(ref: string | null): Promise<unknown>;
  act(move: string, words?: string, conf?: string | null): void;
  undo(): void;
  redo(): void;
  viewPiece(i: number | null): void;
  onKey(e: unknown): void;
  deskClick(e: unknown): void;
  render(): void;
  dStage(p: Piece): string;
  vivaComment(): string;
  parseRecord(comments: string[]): { pieces: Record<string, { status: string }> };
  mapOrder(pieces: PagePiece[]): Piece[];
  setShelf(list: unknown[]): void;
  setSky(sky: unknown): void;
  setFetch(f: Fetch | undefined): void;
  readonly S: State;
}

// ---------- The page, under stubs passed in as its globals. ----------
interface El {
  id: string;
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  value: string;
  disabled: boolean;
  scrollTop: number;
  scrollHeight: number;
  focus(): void;
  onclick: (() => void) | null;
}
const els = new Map<string, El>();
function el(id: string): El {
  let e = els.get(id);
  if (!e) {
    e = {
      id,
      innerHTML: '',
      textContent: '',
      hidden: false,
      value: '',
      disabled: false,
      scrollTop: 0,
      scrollHeight: 0,
      focus() {},
      onclick: null,
    };
    els.set(id, e);
  }
  return e;
}
const location = {
  search: '?issue=example',
  href: 'http://x/?issue=example',
  toString() {
    return this.href;
  },
};
const stubs = {
  document: {
    getElementById: (id: string) => (['words', 'msgs', 'sheet'].includes(id) ? null : el(id)),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  },
  location,
  history: { replaceState() {} },
  setTimeout: (f: () => void) => f(),
  window: { scrollTo() {}, addEventListener() {} },
};
// No server: fetch starts undefined, so the page skips its own loading; the live checks set it.
const boot = new Function(
  ...Object.keys(stubs),
  `let fetch;
${src}
;return { load, reset, restart, resume, resumeOrRestart, go, act, undo, redo, viewPiece, onKey, deskClick, shelfView, render, dStage, vivaComment, parseRecord, mapOrder,
    setShelf: (v) => { SHELF = v; }, setSky: (v) => { SKY = v; }, setFetch: (f) => { fetch = f; }, get S() { return S; } };`,
);
const api: Page = boot(...Object.values(stubs));

const BAD = /undefined|NaN|\[object Object\]/;
/** Renders the page and returns its HTML, which must hold no bad token and no em dash. */
function check(): string {
  api.render();
  const h = el('app').innerHTML;
  expect(h).not.toMatch(BAD);
  expect(h).not.toContain('—');
  return h;
}
const isBad = (h: string) => BAD.test(h) || h.includes('—');
/** The classes of a move's button on the aim strip or the bench. */
const classOf = (h: string, move: string) =>
  (h.match(new RegExp(`<button class="(key[^"]*)" data-move="${move}"`))?.[1] ?? '').split(/\s+/);
const keyOf = (h: string, move: string) =>
  h.match(new RegExp(`<button class="key[^"]*" data-move="${move}"[^>]*>`))?.[0] ?? '';
/** A key pressed on the desk, or in the slip's words with `inWords`. */
function press(key: string, more: { shift?: boolean; inWords?: boolean } = {}) {
  const target = {
    id: more.inWords ? 'words' : '',
    closest: (sel: string) => (more.inWords && sel.includes('textarea') ? {} : null),
  };
  api.onKey({ key, shiftKey: !!more.shift, target, preventDefault() {} });
}
/** A click on the desk, on an element with these data attributes. */
function click(attrs: Record<string, string>) {
  const camel = (k: string) =>
    k.replace(/^data-/, '').replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
  const target = {
    dataset: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [camel(k), v])),
    hasAttribute: (a: string) => a in attrs,
    closest: (sel: string) =>
      sel.split(',').some((x) => x.trim().slice(1, -1) in attrs) ? target : null,
  };
  api.deskClick({ target });
}

const fixture = (name: string) => readFixture(read(`./fixtures/${name}.md`), name);
/** An issue as the server serves it: its text read into pieces by pieces.ts. */
const served = (ref: string, text: IssueText, more: Partial<Issue> = {}): Issue => ({
  ref,
  number: null,
  url: null,
  fixture: true,
  ...text,
  ...readIssue(text),
  ...more,
});
const example = fixture('example');
const theory = fixture('theory-example');
/** The theory fixture with more open objections after its own. */
const theoryWith = (objections: string) => {
  const body = theory.body.replace(
    '  - *Author, conceded:* MOCK. A real cost of R2.\n',
    `  - *Author, conceded:* MOCK. A real cost of R2.\n${objections}\n`,
  );
  return { body, ...readIssue({ title: theory.title, body }) };
};
const issue = served('example', example);
const parsed = issue.pieces;
const pieceIn = (list: PagePiece[]) => (id: string) => list.find((p) => p.id === id)!;
const q = (id: string) => api.S.pieces.find((p) => p.id === id)!;
const ids = (list: PagePiece[]) => list.map((p) => p.id).join(' ');
const kinds = (list: PagePiece[]) => list.map((p) => p.kind).join(' ');

beforeEach(() => {
  location.search = '?issue=example';
  api.setFetch(undefined);
});

describe('the issue, read by the server', () => {
  test('the fixtures are in the format, with no departures', () => {
    expect(issue.problems).toEqual([]);
    expect(readIssue(fixture('theory-example')).problems).toEqual([]);
    expect(example.title).toBe('✧ The excess rests as Calm');
    expect(example.body.startsWith('A **question map**')).toBe(true);
  });

  test('a question map', () => {
    const by = pieceIn(parsed);
    expect(ids(parsed)).toBe('H1 H2 R1 A1 A2 A3');
    expect(by('R1').needs).toEqual(['H1']);
    expect(by('R1').says).not.toMatch(/\(H1\)/);
    expect(by('A1').needs).toEqual(['R1']);
    expect(by('H2').lines.some((l) => l.ref === 'Bead (Tenet)')).toBe(true);
    expect(by('A1').play).toBeTruthy();
    // A held claim or a rule carries its worked case too, as plain text; H1 has none.
    expect(by('H2').play).toMatch(/^your Joy is 30, at a Joy mood capacity of 30\. You recount/);
    expect(by('R1').play).toMatch(/^your Joy is at its mood capacity/);
    expect(by('H1').play).toBeUndefined();
    expect(by('A1').by).toMatch(/Occam/);
    expect(by('A2').bill).toMatch(/^Costs in play: /);
    for (const p of parsed) for (const l of p.lines) expect(l.ref + l.text).not.toMatch(/\]\(|\*/);
    expect(issue.head).toEqual({ map: true, maps: '#53', verdict: 'Reduced to a question' });
    expect(issue.links).toEqual([]);
    expect(issue.claims).toEqual([53]);
  });

  test('needs come from citations and needs lines, not from quotes', () => {
    const body = example.body
      .replace('"the part of the circle not pinched towards any emotion"', '"as R2 and H2 say"')
      .replace('caps a lobe only (H1).', 'caps a lobe only (H1), unlike R3.');
    const by = pieceIn(readIssue({ title: example.title, body }).pieces);
    expect(by('R1').lines.some((l) => l.text.includes('R2'))).toBe(true);
    expect(by('R1').needs).toEqual(['H1']);
  });

  test('issue #189, the first posted map', () => {
    const m189 = readIssue({
      title: '✧ The fallen cap',
      body: readFileSync(
        new URL('../../src/lib/theories/fixtures/issue-189.md', import.meta.url),
        'utf8',
      ),
    });
    const by = pieceIn(m189.pieces);
    expect(m189.problems).toEqual([]);
    expect(m189.head).toEqual({ map: true, maps: '#170', verdict: 'Reduced to a question' });
    expect(m189.claims).toEqual([170]);
    expect(ids(m189.pieces)).toBe('H1 H2 H3 R1 A1 A2');
    expect(kinds(m189.pieces)).toBe('held held held rule reading reading');
    expect(by('H1').says).toMatch(/^The maximum never causes an outburst\./);
    expect(by('H1').lines).toHaveLength(3);
    expect(by('R1').lines.some((l) => l.word === 'overturns')).toBe(true);
    expect(by('A1').title).toBe('The surplus leaves at once');
    expect(by('A1').by).toMatch(/^the theorycrafter/);
    expect(by('A1').says).not.toMatch(/Proposed by/);
    expect(by('A1').play).toMatch(/^Fed full/);
    expect(by('A1').needs).toEqual(['R1']);
    expect(by('A1').bill).toMatch(
      /^Gains: The maximum really bounds[\s\S]* Costs in play: A fed will/,
    );
    expect(by('A2').needs).toEqual([]);
    expect(by('A2').bill).toMatch(/^Gains: No new rule/);
    // The open objection is against A1 alone.
    expect(by('A1').objections).toEqual([
      {
        who: 'Occam, rounds 2 and 3',
        text: expect.stringMatching(/^Reading A2 answers\. A count from the text/),
        answer: expect.stringMatching(
          /^conceded: "Rival-2 answers #170[\s\S]*a map and not a theory$/,
        ),
      },
    ]);
    expect(by('A2').objections).toBeUndefined();
  });

  test('a worked case has its own In play section, apart from the evidence, live and read back', () => {
    api.load(issue);
    expect(check()).not.toContain('In play');
    api.act('park');
    expect(api.S.pieces[api.S.cur].id).toBe('H2');
    const h = check();
    expect(h).toMatch(/Evidence <span>[\s\S]*In play <span>a worked case of the piece<\/span>/);
    // One sentence a step, numbered in the mark's place.
    const steps = [
      ...h.matchAll(
        /class="ln step"><span class="mk">(\d)<\/span><span class="wd"><\/span><span class="q">([^<]*)/g,
      ),
    ];
    expect(steps.map((m) => m[1])).toEqual(['1', '2', '3']);
    expect(steps[0][2]).toBe('your Joy is 30, at a Joy mood capacity of 30.');
    expect(steps[2][2]).toBe('Your Joy drops to 20 with it, and you spend nothing.');
    api.act('park');
    api.viewPiece(1);
    expect(check()).toMatch(
      /In play <span>a worked case of the piece<\/span><\/div><\/div><div class="d-plain d-step"><div class="ln step"><span class="mk">1</,
    );
  });

  test("an issue named in a piece or in Claude's lines links to it on GitHub", () => {
    api.load(issue);
    for (let i = 0; i < 6 && api.S.pieces[api.S.cur].id !== 'A2'; i++) api.act('park');
    expect(api.S.pieces[api.S.cur].id).toBe('A2');
    const h = check();
    expect(h).toContain(
      'closed <a class="iss" href="https://github.com/TAGC/oneiros/issues/153" target="_blank" rel="noopener">#153</a>',
    );
    api.S.thread.push({
      who: 'claude',
      piece: 'A2',
      kind: 'answer',
      t: '10:00',
      lines: ['✔ This answers part of #71, and ✧#189 too; not issue-7 or a/#8.'],
    });
    const t = check();
    expect(t).toContain('part of <a class="iss" href="https://github.com/TAGC/oneiros/issues/71"');
    expect(t).toContain('>✧#189</a>');
    expect(t).not.toMatch(/issues\/(7|8)"/);
  });

  test("an accepted piece's confidence shows as its status icon, named in the tooltip", () => {
    api.load(issue);
    // The accept buttons carry the same icons beside their words.
    api.S.accepting = { conf: null };
    expect(check()).toContain(
      'data-conf="Dogma"><kbd>4</kbd><img class="conf" src="icons/dogma-128.webp" alt="Dogma" title="Dogma">Dogma</button>',
    );
    api.S.accepting = null;
    api.act('accept', '', 'Tenet');
    const h = check();
    expect(h).toMatch(
      /title="What held; accepted at Tenet[^"]*"[^>]*>.*H1 <span class="nd"><\/span><img class="conf" src="icons\/tenet-128\.webp" alt="Tenet" title="Tenet">/,
    );
  });

  test('two open objections against one piece: both kept, both drawn', () => {
    const t = theoryWith(
      '- ⚔ **Against R2: a second cost.** *(Occam)* MOCK. Another proof.\n  - *Author, rebutted:* MOCK. No.',
    );
    expect(t.problems).toEqual([]);
    const r2 = pieceIn(t.pieces)('R2');
    expect(r2.objections?.map((o) => o.who)).toEqual(['Exploiter', 'Occam']);
    api.load(served('theory-example', { title: theory.title, body: t.body }));
    api.act('accept', '', 'Notion');
    api.act('park');
    expect(api.S.pieces[api.S.cur].id).toBe('R2');
    const h = check();
    expect(h.match(/class="d-attack"/g) ?? []).toHaveLength(2);
    expect(h).toContain('a second cost. MOCK. Another proof.');
  });

  test('an objection on no piece is kept: shown at the opening and the close', () => {
    const t = theoryWith(
      [
        '- ⚔ **A theory-wide cost.** *(Canon)* MOCK. Proof one.',
        '  - *Author, rebutted:* MOCK. No.',
        '- ⚔ **Against R9: a lost piece.** *(Occam)* MOCK. Proof two.',
        '  - *Author, conceded:* MOCK. Yes.',
      ].join('\n'),
    );
    expect(t.objections).toEqual([
      expect.objectContaining({ who: 'Canon', text: 'A theory-wide cost. MOCK. Proof one.' }),
      expect.objectContaining({ who: 'Occam', against: 'R9' }),
    ]);
    expect(t.objections[0].against).toBeUndefined();
    expect(t.problems).toEqual(['Open objections: "a lost piece" is against R9, not a piece']);
    api.load(served('theory-example', { title: theory.title, body: t.body }));
    const opening = api.S.thread[0].lines!.join('\n');
    expect(opening).toContain(
      '⚔ Open objection against the whole theory (Canon): A theory-wide cost. MOCK. Proof one. Author: rebutted: MOCK. No.',
    );
    expect(opening).toContain('⚔ Open objection against R9, which is not a piece (Occam)');
    expect(check()).toContain('A theory-wide cost.');
    api.act('accept', '', 'Notion');
    api.act('park');
    api.act('park');
    api.act('park');
    api.act('park');
    expect(api.S.done).toBe(true);
    const close = check();
    expect(close).toContain('Open objections on no piece');
    expect(close).toContain('against R9, which is not a piece');
  });

  test('where the body departs from the format, the source bar says so', () => {
    api.load(issue);
    check();
    expect(el('replay').innerHTML).not.toContain('departs from the format');
    api.load(served('untitled', { title: 'No star', body: example.body }));
    check();
    expect(el('replay').innerHTML).toContain(
      'The body departs from the format: title does not start with &quot;✧ &quot;',
    );
  });

  test('a theory: new terms, new rules and answers by issue number', () => {
    const t = readIssue(fixture('theory-example'));
    const by = pieceIn(t.pieces);
    expect(ids(t.pieces)).toBe('pull R1 R2 #182 #167');
    expect(kinds(t.pieces)).toBe('term rule rule answer answer');
    expect(by('pull').says).toMatch(/How strongly/);
    expect(by('pull').note).toMatch(/^Why no existing term fits: /);
    expect(by('#182').needs).toEqual(['R1']);
    expect(by('#167').needs).toEqual(['R2']);
    expect(by('#182').says).toMatch(/strongest manifest force/);
    expect(by('#182').title).toMatch(/What draws Attention/);
    expect(by('#167').lines).toHaveLength(2);
    expect(by('R2').objections).toEqual([
      {
        who: 'Exploiter',
        text: 'it hides every held feeling. MOCK. Hold everything and nothing notices you.',
        answer: 'conceded: MOCK. A real cost of R2',
      },
    ]);
    expect(t.head).toEqual({ map: false, maps: null, verdict: 'Passed with open objections' });
    expect(t.links).toEqual([{ to: 903, kind: 'rival' }]);
    expect(t.claims).toEqual([182, 167]);
  });
});

// A viva through every move. Each step names the piece it expects to be current.
const lineOf = (ref: string) => api.S.pieces[api.S.cur].lines.findIndex((l) => l.ref === ref);
const VIVA: { piece: string; move: string; words?: string; conf?: string; aim?: () => Aim }[] = [
  {
    piece: 'H1',
    move: 'challenge',
    words: 'A lobe is a motion, not an amount.',
    aim: () => ({ label: 'Statement 1', text: 'x' }),
  },
  { piece: 'H1', move: 'amend', words: 'A lobe is how much of the will moves that way.' },
  { piece: 'H2', move: 'ask', words: 'Walk me through a Fear memory.' },
  {
    piece: 'H2',
    move: 'correct',
    words: 'I never agreed that line.',
    aim: () => ({ label: 'line', text: 'x', line: lineOf('Bead (Tenet)') }),
  },
  { piece: 'H2', move: 'accept', conf: 'Tenet' },
  { piece: 'R1', move: 'park' },
  { piece: 'A1', move: 'lean', words: 'Lean against.' },
  {
    piece: 'A2',
    move: 'ask',
    words: 'How do A1 and A2 differ?',
    aim: () => ({ label: 'Pit', text: 'A2 against A1' }),
  },
  { piece: 'A2', move: 'park' },
  { piece: 'A3', move: 'refute', words: 'Nothing here harms.' },
];
function play(n: number) {
  api.load(issue);
  for (let i = 0; i < n; i++) {
    const s = VIVA[i];
    const at = api.S.pieces[api.S.cur]?.id;
    if (at !== s.piece) throw new Error(`step ${i}: expected ${s.piece}, at ${at}`);
    if (s.aim) api.S.aim = s.aim();
    api.act(s.move, s.words ?? '', s.conf ?? null);
  }
}
// <name>.json: an issue with a history, its body from the fixture named by "bodyFrom".
const fixtureIssue = (name: string): Issue => {
  const { bodyFrom: _, ...j } = JSON.parse(read(`./fixtures/${name}.json`));
  return served(name, { title: j.title, body: example.body }, j);
};

describe('the viva', () => {
  test('a rule no reading needs goes last, in a group of its own', () => {
    const loose = api.mapOrder([
      ...parsed,
      { id: 'R9', kind: 'rule', says: 'x', lines: [], needs: [] },
    ]);
    expect(loose.at(-1)!.id).toBe('R9');
    expect(loose.at(-1)!.group).toBe('loose');
  });

  test('a map is examined like a thesis: what held, then each answer after its rules', () => {
    api.load(issue);
    expect(ids(api.S.pieces)).toBe('H1 H2 R1 A1 A2 A3');
    expect(api.S.pieces.map((p) => p.group ?? '-').join(' ')).toBe('- - A1 A1 A2 A3');
    expect(q('A3').missing).toMatch(/Coherence damage/);
    const board = check();
    expect(board).toMatch(/class="d-grp">A1<[\s\S]*?R1[\s\S]*?class="d-grp">A2</);
    expect(board).not.toContain('needed by no answer');
    expect(board).toContain('R?');
  });

  test('the whole viva, then its close', () => {
    play(VIVA.length);
    const S = api.S;
    expect(S.done).toBe(true);
    expect(q('H1').status).toBe('amended');
    expect(q('H2').status).toBe('accepted');
    // Amending H1 makes R1 and A1 stale.
    expect(q('R1').wasStale && q('A1').wasStale).toBe(true);
    expect(q('R1').status).toBe('parked');
    expect(q('A1').status).toBe('leaned');
    // The aimed correction knocks out the Bead line.
    expect(q('H2').knocked?.[0]?.ref).toBe('Bead (Tenet)');
    expect(q('A3').status).toBe('refuted');
    const close = check();
    for (const want of [
      '## Pieces',
      '**A1. It rests as Calm.**',
      '&gt; Nothing here harms.',
      'Went stale in this viva: R1, A1',
      'Strike through, not deleted: A3',
      'Mark &quot;Amended by the designer&quot;: H1',
      'there is nowhere to post it',
    ])
      expect(close).toContain(want);
    S.afterRound = true;
    check();
  });

  test("reword: one statement in the designer's words, and the piece stays for its ruling", () => {
    play(5);
    expect(api.S.pieces[api.S.cur].id).toBe('R1');
    const before = q('R1').says;
    const status = q('R1').status;
    const desk = check();
    // The ruler is on the whole piece: reword stays on the strip, dimmed, with the reason.
    expect(classOf(desk, 'reword')).toContain('off');
    expect(keyOf(desk, 'reword')).toContain('title="Aim at a statement first."');
    // Unaimed, or aimed at an evidence line, a reword is refused.
    const n = api.S.log.length;
    api.act('reword', 'Anything.');
    api.S.aim = { label: 'line', text: 'x', line: 0 };
    api.act('reword', 'Anything.');
    expect(api.S.log.length).toBe(n);
    // Aimed at the second statement: only that one changes.
    api.S.aim = { label: 'Statement 2', text: 'x' };
    api.act('reword', 'Force landing past it joins the mood as Calm.');
    expect(api.S.pieces[api.S.cur].id).toBe('R1');
    expect(q('R1').status).toBe(status);
    expect(q('R1').says).toBe(
      'Mood capacity caps a lobe only. Force landing past it joins the mood as Calm.',
    );
    const after = check();
    expect(after).toContain('reworded</span>');
    expect(after).toContain(`Was: ${before.split('only. ')[1]}`);
    const record = api.vivaComment();
    expect(record).toContain('**R1.** reworded statement 2:');
    expect(record).toContain('marked "Reworded by the designer": R1.');
  });

  test('reword on a piece of one statement needs no aim', () => {
    api.load(issue);
    api.act('reword', 'A lobe of the mood is an amount of force, capped by mood capacity.');
    expect(api.S.pieces[api.S.cur].id).toBe('H1');
    expect(q('H1').says).toBe('A lobe of the mood is an amount of force, capped by mood capacity.');
    expect(classOf(check(), 'reword')).not.toContain('off');
  });

  test('a past piece opens from the track to read, and goes back', () => {
    play(3);
    expect(api.S.pieces[api.S.cur].id).toBe('H2');
    const desk = check();
    expect(desk).toMatch(/data-view="0"/);
    api.viewPiece(0);
    const past = check();
    expect(past).toContain('read only');
    expect(past).toContain('Your amendment:');
    expect(past).toContain('A lobe is how much of the will moves that way.');
    // Its whole exchange, the challenge too; no moves, no aiming, no correcting.
    expect(past).toContain('A lobe is a motion, not an amount.');
    expect(past).not.toMatch(/data-move=|data-stop=|data-take=|data-offer=/);
    expect(past).toContain('back to H2');
    // The current piece is the sitting itself.
    api.viewPiece(api.S.cur);
    expect(api.S.view).toBeNull();
    expect(check()).toMatch(/data-move=/);
  });

  test('free play from every point: an aimed ask, a challenge, a ruling, then a close', () => {
    const errs: string[] = [];
    const render = (label: string) => {
      api.render();
      if (isBad(el('app').innerHTML)) errs.push(`${label}: bad token in HTML`);
    };
    for (let n = 0; n <= VIVA.length; n++) {
      try {
        play(n);
        render(`step ${n}`);
        const S = api.S;
        if (S.done || S.challenged) continue;
        S.aim = { label: 'Statement 1', text: 'x' };
        api.act('ask', 'free ask');
        const lastYou = [...S.thread].reverse().find((m) => m.who === 'you')!;
        if (lastYou.words !== 'free ask' || lastYou.aim?.label !== 'Statement 1')
          errs.push(`step ${n}: aim or words not kept apart`);
        api.act('challenge', 'free challenge');
        if (S.challenged !== S.pieces[S.cur].id)
          errs.push(`step ${n}: challenge did not wait for a ruling`);
        render(`step ${n} after challenge`);
        api.act('stand');
        const p = S.pieces[S.cur];
        if (p.status === 'stale') {
          api.act('accept', '', 'Tenet');
          if (q(p.id).status === 'accepted') errs.push(`step ${n}: stale piece accepted`);
          api.act('lean', 'free lean');
        } else api.act('park');
        render(`step ${n} free play`);
      } catch (e) {
        errs.push(`step ${n}: ${(e as Error).stack}`);
      }
    }
    expect(errs).toEqual([]);
  });

  test('the aim strip says what the ruler is on; the bench rules on all of the piece, with no aim', () => {
    play(0);
    let h = check();
    expect(h).toContain('<span class="lab" title="on all of H1">on all of <b>H1</b></span>');
    expect(h).toContain('<span class="lab">rulings on all of <b>H1</b></span>');
    api.S.aim = { label: 'Statement 1', text: 'Mood capacity caps a lobe.' };
    h = check();
    expect(h).toContain('<span class="lab" title="on S1">on <b>S1</b></span>');
    expect(h).toContain('<span class="lab">rulings on all of <b>H1</b></span>');
    api.act('amend', 'Say it plainly.');
    const you = [...api.S.thread].reverse().find((m) => m.who === 'you')!;
    expect(you.aim).toBeNull();
  });

  test('aiming at one of two lines with one label lights only that one', () => {
    play(0);
    api.S.aim = { label: '✔ from Mood (Tenet)', text: 'x', line: 0 };
    expect(check().match(/class="d-line k-ev aimed/g) ?? []).toHaveLength(1);
  });

  test('accept: four confidences, none lit, and Enter seals only once one is lit', () => {
    play(3);
    press('y');
    let h = check();
    expect(api.S.accepting).toEqual({ conf: null });
    expect(h).not.toContain('d-conf lit');
    expect(h).toContain('<button class="d-seal" data-seal disabled>');
    press('Enter');
    expect(q('H2').status).toBe('todo');
    press('2');
    h = check();
    expect(h).toContain('<button class="d-conf lit" data-conf="Tenet">');
    press('Enter');
    expect(q('H2').status).toBe('accepted');
    expect(q('H2').confidence).toBe('Tenet');
  });

  test('an issue that already had a viva: its record comes back as stages', () => {
    api.load(fixtureIssue('example-posted'));
    expect(q('H1').status).toBe('amended');
    expect(q('H2').status).toBe('accepted');
    expect(q('H2').confidence).toBe('Tenet');
    expect(q('A2').status).toBe('refuted');
    expect(['H1', 'H2', 'A2'].map((id) => api.dStage(q(id)))).toEqual([
      'recorded',
      'recorded',
      'recorded',
    ]);
    expect(q('R1').status).toBe('stale');
    expect(q('A1').status).toBe('stale');
    // Parked pieces come back to the viva, which starts at R1.
    expect(q('A3').status).toBe('todo');
    expect(api.S.pieces[api.S.cur].id).toBe('R1');
    expect(api.S.done).toBe(false);
    expect(check()).toMatch(/<b>Recorded<\/b>[\s\S]*?H1[\s\S]*?<b>Landed/);
  });

  test('an issue closed as completed: accepted and amended pieces land', () => {
    api.load(fixtureIssue('example-landed'));
    expect(api.dStage(q('H1'))).toBe('landed');
    expect(api.dStage(q('H2'))).toBe('landed');
    // A struck piece stays at Recorded.
    expect(api.dStage(q('A2'))).toBe('recorded');
    check();
  });

  test('a theory viva, and its record read back', () => {
    api.load(served('theory-example', fixture('theory-example')));
    expect(check()).toMatch(/Why no existing term fits/);
    api.act('accept', '', 'Notion'); // pull
    api.act('park'); // R1
    api.act('refute', 'No.'); // R2: #167 needs it, so it goes moot
    expect(q('#167').status).toBe('moot');
    api.act('accept', '', 'Tenet'); // #182 brings R1 with it
    expect(q('#182').status).toBe('accepted');
    expect(q('R1').status).toBe('accepted');
    expect(api.S.done).toBe(true);
    const draft = api.vivaComment();
    check();
    // The draft, posted, must read back as the same record.
    const rec = api.parseRecord([draft]);
    const got = Object.entries(rec.pieces)
      .map(([id, r]) => `${id}:${r.status}`)
      .sort()
      .join(' ');
    expect(got).toBe('#182:accepted R1:accepted R2:refuted pull:accepted');
  });
});

// The desk: a ruler over the sheet, the aim strip and the bench, words written in place. Driven
// by its keys, as the designer drives it.
describe('the desk', () => {
  /** The example, with every piece before `id` parked. */
  const at = (id: string) => {
    api.load(issue);
    while (api.S.pieces[api.S.cur].id !== id) api.act('park');
  };
  const aimed = () => api.S.aim?.label ?? 'whole';
  const said = () => api.S.log.at(-1);

  test('the ruler stops at the title, each statement and each evidence line, then stays at the ends', () => {
    at('R1');
    let h = check();
    // The whole piece aimed: the title and the statements in one band, said in the kicker.
    expect(h).toContain('<div class="d-piece whole">');
    expect(h).toContain('<span class="d-whole">· the whole piece</span>');
    expect(h).not.toContain('lifts it to the whole piece');
    const down: string[] = [];
    for (let i = 0; i < 7; i++) {
      press(i % 2 ? 'ArrowDown' : 'j');
      down.push(aimed());
    }
    expect(down).toEqual([
      'Statement 1',
      'Statement 2',
      '✔ from Raw magic (Tenet)',
      '✔ from Calm (Notion)',
      '⚠ stretches Held and manifest (Tenet)',
      '✘ overturns Force (Tenet)',
      '✘ overturns Force (Tenet)',
    ]);
    press('k');
    press('ArrowUp');
    expect(aimed()).toBe('✔ from Calm (Notion)');
    h = check();
    // A line aimed has the band to itself.
    expect(h).toContain('<div class="d-piece ">');
    expect(h.match(/class="d-line [^"]*\baimed\b/g) ?? []).toHaveLength(1);
    expect(h).toContain('<div class="d-line k-ev aimed" data-stop="E1">');
    expect(h).toContain('lifts it to the whole piece');
    press('0');
    expect(aimed()).toBe('whole');
    // A click drops the ruler on its stop.
    click({ 'data-stop': 'S2' });
    expect(aimed()).toBe('Statement 2');
    expect(check()).toContain('<div class="d-line k-stmt aimed" data-stop="S2">');
  });

  test('the aim strip names what the ruler is on and dims the moves that do not fit, in place', () => {
    at('R1');
    const strip = () => {
      const h = check();
      const keys = ['ask', 'challenge', 'reword', 'correct'];
      return {
        lab: h.match(/<div class="d-bar aim"><span class="lab"[^>]*>(.*?)<\/span><div/)?.[1],
        off: keys.filter((m) => classOf(h, m).includes('off')),
        order: [...h.matchAll(/<div class="d-bar aim">[\s\S]*?<\/div><\/div>/g)][0][0].match(
          /data-move="\w+"/g,
        ),
      };
    };
    const whole = strip();
    expect(whole.lab).toBe('on all of <b>R1</b>');
    expect(whole.off).toEqual(['reword', 'correct']);
    expect(keyOf(check(), 'correct')).toContain('title="Aim at an evidence line first."');
    press('j');
    const s1 = strip();
    expect(s1.lab).toBe('on <b>S1</b>');
    expect(s1.off).toEqual(['correct']);
    press('j');
    press('j');
    const ev = strip();
    expect(ev.lab).toBe('on <b>✔ Raw magic (Tenet)</b>');
    expect(ev.off).toEqual(['reword']);
    // Every stop shows the same four keys in the same order.
    expect(s1.order).toEqual(whole.order);
    expect(ev.order).toEqual(whole.order);
    // A dimmed key does nothing but say why.
    press('w');
    expect(api.S.slip).toBeNull();
    // The bench lines up under it, with the rulings on all of the piece.
    expect(check()).toContain('<span class="lab">rulings on all of <b>R1</b></span>');
  });

  test('no box for words until a move is chosen; Enter sends, Shift+Enter does not', () => {
    at('H2');
    expect(check()).not.toContain('<textarea');
    press('a');
    expect(api.S.slip).toEqual({ move: 'ask' });
    let h = check();
    expect(h).toContain('<textarea id="words"');
    // On the whole piece, the slip sits under the last statement, inside the band.
    expect(h).toMatch(
      /<div class="d-piece whole">[\s\S]*<div class="d-sliprow"><div class="d-slip ask">/,
    );
    expect(h).toContain('on all of H2');
    api.S.draft = 'Walk me through it.';
    press('Enter', { shift: true, inWords: true });
    expect(said()?.move).not.toBe('ask');
    press('Enter', { inWords: true });
    expect(said()).toMatchObject({ move: 'ask', words: 'Walk me through it.' });
    h = check();
    expect(h).not.toContain('<textarea');
  });

  test('Esc backs out one level: the slip, then the ruler, then nothing', () => {
    at('R1');
    press('j');
    press('j');
    press('c');
    api.S.draft = 'Not so.';
    expect(check()).toMatch(
      /data-stop="S2">[\s\S]*?<div class="d-sliprow"><div class="d-slip challenge">/,
    );
    press('Escape', { inWords: true });
    expect(api.S.slip).toBeNull();
    expect(aimed()).toBe('Statement 2');
    press('Escape');
    expect(aimed()).toBe('whole');
    const before = JSON.stringify([api.S.slip, api.S.aim, api.S.accepting, api.S.log.length]);
    press('Escape');
    expect(JSON.stringify([api.S.slip, api.S.aim, api.S.accepting, api.S.log.length])).toBe(before);
    // Esc closes the accept chips too, and a ruling's slip.
    press('y');
    expect(api.S.accepting).not.toBeNull();
    press('Escape');
    expect(api.S.accepting).toBeNull();
    press('m');
    expect(check()).toContain('If your amendment changes the framing, these would go stale: A1.');
    press('Escape');
    expect(api.S.slip).toBeNull();
  });

  test('a ruling’s words stay as the ruler moves: the ruling is on the whole piece', () => {
    at('R1');
    press('m');
    api.S.draft = 'Make it two lobes.';
    press('j');
    click({ 'data-stop': 'E1' });
    expect(aimed()).toBe('✔ from Calm (Notion)');
    expect(api.S.slip).toEqual({ move: 'amend' });
    expect(api.S.draft).toBe('Make it two lobes.');
    // A reword is on its statement: moving off it drops it.
    press('0');
    press('j');
    press('w');
    press('j');
    expect(api.S.slip).toBeNull();
  });

  test('reword turns the statement into a diff, prefilled, and sends only new words', () => {
    at('R1');
    press('j');
    press('j');
    press('w');
    const old =
      "Force from a spell that lands past the emotion's mood capacity joins the mood as Calm.";
    expect(api.S.slip).toEqual({ move: 'reword' });
    expect(api.S.draft).toBe(old);
    const h = check();
    expect(h).toContain(
      `<div class="d-minus"><span class="d-n">S2</span><span class="sg">−</span><span class="old">${old}</span></div>`,
    );
    expect(h).toMatch(/<div class="d-plus">[\s\S]*?<textarea id="words"/);
    // The same words again are no reword.
    const n = api.S.log.length;
    press('Enter', { inWords: true });
    expect(api.S.log.length).toBe(n);
    api.S.draft = 'Force landing past it joins the mood as Calm.';
    press('Enter', { inWords: true });
    expect(said()).toMatchObject({ move: 'reword', aim: 'Statement 2' });
    expect(q('R1').says).toBe(
      'Mood capacity caps a lobe only. Force landing past it joins the mood as Calm.',
    );
    expect(api.S.slip).toBeNull();
    // On a piece of one statement, reword fits the whole piece and aims at that statement.
    at('H2');
    press('w');
    expect(aimed()).toBe('Statement 1');
    expect(api.S.slip?.move).toBe('reword');
  });

  test('an offer is a card in the exchange, taken with t into the reword, and retired by a reword', () => {
    at('R1');
    press('j');
    press('j');
    press('a');
    api.S.draft = 'Plainer?';
    press('Enter', { inWords: true });
    // The canned reply offers new wording for S2.
    const offer = api.S.thread.at(-1)!;
    expect(offer).toMatchObject({ kind: 'offer', piece: 'R1', n: 2 });
    let h = check();
    expect(h).toContain('offer · reword S2</span>');
    expect(h).toMatch(/<div class="d-offer  next" data-offer="\d+"/);
    expect(h).toContain('<span class="take"><kbd>t</kbd>take</span>');
    // The move put the ruler back on the whole piece: the strip keeps the take key's place, hidden.
    expect(h).toMatch(/<button class="key offer away" data-take [^>]*disabled>/);
    press('j');
    press('j');
    expect(check()).toMatch(/<button class="key offer " data-take [^>]*"\s*>/);
    press('0');
    // t takes it from anywhere: the reword opens on S2 with Claude's words, still editable.
    press('t');
    expect(aimed()).toBe('Statement 2');
    expect(api.S.slip?.move).toBe('reword');
    expect(api.S.slip?.offer).toBe(offer);
    expect(api.S.draft).toBe(offer.words!);
    h = check();
    expect(h).toContain('Claude’s words: yours only once you send.');
    expect(h).toMatch(/<button class="key offer away" data-take [^>]*disabled>/);
    press('Enter', { inWords: true });
    expect(said()).toMatchObject({ move: 'reword', words: offer.words });
    h = check();
    expect(h).toContain('Taken: sent as your reword.');
    expect(h).not.toContain('data-offer=');
    expect(h).not.toContain('data-take');
    // A newer offer on S1, then the designer's own reword of S1: the offer is retired.
    press('j');
    press('a');
    api.S.draft = 'And this one?';
    press('Enter', { inWords: true });
    press('j');
    press('w');
    api.S.draft = 'Mood capacity caps one lobe, no more.';
    press('Enter', { inWords: true });
    h = check();
    expect(h).toContain('Retired: you reworded S1.');
    // No open offer: t takes nothing.
    press('t');
    expect(api.S.slip).toBeNull();
  });

  test('a click on an offer card takes it, as t does', () => {
    at('R1');
    press('j');
    press('c');
    api.S.draft = 'Too broad.';
    press('Enter', { inWords: true });
    const offer = api.S.thread.at(-1)!;
    expect(offer.kind).toBe('offer');
    // While the challenge waits for a ruling, the offer waits too.
    let h = check();
    expect(h).toContain('<span>after your ruling</span>');
    expect(h).not.toContain('data-offer=');
    expect(h).not.toMatch(/class="d-offer [^"]*\bnext\b/);
    press('t');
    expect(api.S.slip).toBeNull();
    press('s');
    h = check();
    const i = h.match(/data-offer="(\d+)"/)![1];
    click({ 'data-offer': i });
    expect(api.S.slip?.offer).toBe(offer);
    expect(aimed()).toBe('Statement 1');
  });

  test('hollow words stop the send: Enter again sends them anyway, Esc goes back to them', () => {
    at('R1');
    press('j');
    press('a');
    api.S.draft = 'Plainer?';
    press('Enter', { inWords: true });
    press('m');
    api.S.draft = 'yes, reword it';
    press('Enter', { inWords: true });
    expect(api.S.warn).toBe('yes, reword it');
    expect(q('R1').status).toBe('todo');
    const h = check();
    expect(h).toContain('This would record “yes, reword it” bare.');
    expect(h).toContain('<kbd>t</kbd>takes Claude’s offer</button>');
    // Esc: back to the words, still in their slip.
    press('Escape');
    expect(api.S.warn).toBeNull();
    expect(api.S.slip?.move).toBe('amend');
    expect(api.S.draft).toBe('yes, reword it');
    // Stopped again, then sent anyway.
    press('Enter', { inWords: true });
    expect(api.S.warn).toBe('yes, reword it');
    press('Enter');
    expect(q('R1').status).toBe('amended');
    expect(q('R1').ruling).toBe('yes, reword it');
    // Words with a claim in them go straight through; so does a lean, which records nothing.
    press('x');
    api.S.draft = 'No page lets Calm be spent.';
    press('Enter', { inWords: true });
    expect(api.S.warn).toBeNull();
    expect(said()).toMatchObject({ move: 'refute', words: 'No page lets Calm be spent.' });
  });

  test('t in the hollow-words warning takes the offer instead', () => {
    at('R1');
    press('j');
    press('a');
    api.S.draft = 'Plainer?';
    press('Enter', { inWords: true });
    press('j');
    press('w');
    api.S.draft = 'ok';
    press('Enter', { inWords: true });
    expect(api.S.warn).toBe('ok');
    press('t');
    expect(api.S.warn).toBeNull();
    expect(api.S.slip?.offer?.kind).toBe('offer');
    expect(api.S.draft).toBe(api.S.slip!.offer!.words!);
  });

  test('accept lists what it also accepts, shows Claude’s pick as grey text, and Esc closes it', () => {
    at('A1');
    q('A1').pick = { text: 'accept A1 at Notion', conf: 'Notion' };
    press('y');
    const h = check();
    expect(h).toContain('Accepting it also accepts:');
    expect(h).toMatch(/<span class="ref">R1<\/span>[^<]*<span class="mute">\(parked\)<\/span>/);
    expect(h).toContain('Claude’s pick: Notion</span>');
    expect(h).not.toContain('d-conf lit');
    // The aim strip goes while the confidences are up.
    expect(h).not.toContain('class="d-bar aim"');
    click({ 'data-conf': 'Certainty' });
    expect(api.S.accepting).toEqual({ conf: 'Certainty' });
    press('Escape');
    expect(api.S.accepting).toBeNull();
    expect(q('A1').status).toBe('todo');
  });

  test('after a challenge, the bench holds only the rulings, and correct aims at the line it knocks out', () => {
    at('H2');
    press('c');
    api.S.draft = 'That line is wrong.';
    press('Enter', { inWords: true });
    let h = check();
    expect(h).toContain('<div class="d-ribbon"><b>Rule on H2</b>');
    expect(h).not.toContain('class="d-bar aim"');
    const bench = h.match(/<div class="d-bar forced">[\s\S]*$/)![0];
    expect([...bench.matchAll(/data-move="(\w+)"/g)].map((m) => m[1])).toEqual([
      'amend',
      'refute',
      'correct',
      'stand',
    ]);
    // Other moves wait for the ruling.
    press('a');
    press('p');
    expect(api.S.slip).toBeNull();
    expect(q('H2').status).toBe('todo');
    // Correct the evidence: the ruler goes to the first evidence line and keeps to the lines.
    press('e');
    expect(api.S.arm).toBe(true);
    expect(aimed()).toBe('✔ from Bead (Tenet)');
    press('j');
    press('j');
    expect(aimed()).toBe('✔ from Mood (Tenet)');
    press('k');
    press('k');
    press('k');
    expect(aimed()).toBe('✔ from Bead (Tenet)');
    expect(check()).toContain('<div class="d-line k-ev aimed armed" data-stop="E0">');
    // e strikes it and opens the reason under it.
    press('e');
    expect(api.S.slip).toEqual({ move: 'correct' });
    h = check();
    expect(h).toContain('<div class="d-line k-ev aimed struck" data-stop="E0">');
    expect(h).toMatch(/data-stop="E0">[\s\S]*?<div class="d-sliprow"><div class="d-slip correct">/);
    api.S.draft = 'I never agreed that line.';
    press('Enter', { inWords: true });
    expect(q('H2').knocked?.[0]?.ref).toBe('Bead (Tenet)');
    expect(api.S.challenged).toBeNull();
    expect(check()).not.toContain('d-ribbon');
  });

  test('a piece with no source lines is corrected as a whole, on the bench', () => {
    at('R1');
    q('R1').lines = [];
    press('c');
    api.S.draft = 'No.';
    press('Enter', { inWords: true });
    press('e');
    expect(api.S.arm).toBe(false);
    expect(api.S.slip).toEqual({ move: 'correct' });
    expect(check()).toContain(
      'The piece has no source lines: this corrects the evidence of the whole piece.',
    );
  });
});

describe('replies to Claude', () => {
  /** The example at H1, with Claude's canned answer to an ask aimed at its first statement. */
  const asked = () => {
    api.load(issue);
    api.S.aim = { label: 'Statement 1', text: 'x' };
    api.act('ask', 'Why?');
    return api.S.thread.findLast((e) => e.who === 'claude' && e.kind === 'reply')!;
  };
  const openOffers = () => api.S.thread.filter((e) => e.kind === 'offer').map((e) => e.words);

  test('r opens the reply slip on the latest answer; Enter sends it, and nothing on the piece changes', () => {
    const answer = asked();
    const offers = openOffers();
    expect(offers).toHaveLength(1);
    expect(check()).toContain('<kbd>r</kbd>reply to Claude');
    press('r');
    expect(api.S.reply?.to).toBe(answer);
    expect(api.S.slip).toBeNull();
    let h = check();
    expect(h).toContain('<b>reply to Claude</b>');
    expect(h).toContain(`on Claude’s answer at ${answer.t}.`);
    expect(h).toContain('<div class="d-claude answering">');
    // A reply needs words.
    press('Enter', { inWords: true });
    expect(api.S.reply).not.toBeNull();
    api.S.draft = 'That is the wrong page.';
    press('Enter', { inWords: true });
    expect(api.S.reply).toBeNull();
    const [you, claude] = api.S.thread.slice(-2);
    expect(you).toMatchObject({
      who: 'you',
      move: 'reply',
      words: 'That is the wrong page.',
      to: answer.t,
    });
    expect(claude).toMatchObject({ who: 'claude', kind: 'reply', piece: 'H1' });
    h = check();
    expect(h).toContain('YOU · REPLY · ');
    expect(h).toContain('“That is the wrong page.”');
    expect(h).not.toContain('<textarea');
    // Not a move: the piece, the aim, the offers and the record stay as they were.
    expect(q('H1').status).toBe('todo');
    expect(api.S.pieces[api.S.cur].id).toBe('H1');
    expect(api.S.challenged).toBeNull();
    expect(api.S.aim).toBeNull();
    expect(openOffers()).toEqual(offers);
    expect(api.S.log.map((e) => e.move)).toEqual(['ask']);
    expect(api.S.events.map((e) => e.move)).toEqual(['ask', 'reply']);
    expect(api.S.events[1]).toMatchObject({ to: answer.t, words: 'That is the wrong page.' });
    expect(api.vivaComment()).not.toContain('wrong page');
    // Its answer can be replied to in turn.
    press('r');
    expect(api.S.reply?.to).toBe(claude);
  });

  test('a reply while a challenge waits keeps the ruling forced', () => {
    api.load(issue);
    api.act('challenge', 'No.');
    press('r');
    api.S.draft = 'You quoted the wrong line.';
    press('Enter', { inWords: true });
    expect(api.S.challenged).toBe('H1');
    const h = check();
    expect(h).toContain('<div class="d-bar forced">');
    expect(h).toContain('<b>Rule on H1</b>');
    press('y');
    expect(q('H1').status).toBe('todo');
    press('s');
    expect(api.S.challenged).toBeNull();
  });

  test('one slip at a time: a move drops the reply slip, and the other way round', () => {
    asked();
    press('a');
    expect(api.S.slip?.move).toBe('ask');
    press('r');
    expect(api.S.slip).toBeNull();
    expect(api.S.reply).not.toBeNull();
    press('c');
    expect(api.S.slip?.move).toBe('challenge');
    expect(api.S.reply).toBeNull();
    // The link on an answer opens it too; Esc drops it.
    const i = api.S.thread.findIndex(
      (e) => e.who === 'claude' && e.kind === 'reply' && e.piece === 'H1',
    );
    expect(check()).toContain(`data-reply="${i}"`);
    click({ 'data-reply': String(i) });
    expect(api.S.reply?.to).toBe(api.S.thread[i]);
    expect(api.S.slip).toBeNull();
    press('Escape', { inWords: true });
    expect(api.S.reply).toBeNull();
  });

  test('no reply with nothing from Claude on the piece, on the close or on a past piece', () => {
    api.load(issue);
    press('r');
    expect(api.S.reply).toBeNull();
    api.act('park');
    api.viewPiece(0);
    press('r');
    expect(api.S.reply).toBeNull();
    expect(check()).not.toContain('data-reply=');
    api.viewPiece(null);
    while (!api.S.done) api.act('park');
    press('r');
    expect(api.S.reply).toBeNull();
  });
});

// What a viva has decided, without the clock or the undo notes: undone and redone, it is the same.
const sitting = () => {
  const S = api.S;
  const strip = <T extends object>(e: T) => ({ ...e, t: undefined });
  return {
    cur: S.cur,
    done: S.done,
    challenged: S.challenged,
    pieces: S.pieces.map((p) => ({ ...p })),
    log: S.log.map(strip),
    events: S.events.map(strip),
    thread: S.thread.filter((e) => !/^(Undid|Redid): /.test(e.lines?.[0] ?? '')).map(strip),
  };
};

describe('undo and redo', () => {
  test('undo then redo, at every point of the viva, restores the same state', () => {
    for (let n = 1; n <= VIVA.length; n++) {
      play(n - 1);
      const before = sitting();
      play(n);
      const after = sitting();
      api.undo();
      expect(sitting()).toEqual(before);
      expect(api.S.thread.at(-1)!.lines).toEqual([
        `Undid: ${VIVA[n - 1].move === 'correct' ? 'correct the evidence' : VIVA[n - 1].move} on ${VIVA[n - 1].piece}.`,
      ]);
      // Back on the piece, aimed as the move was, with no slip open.
      expect(api.S.pieces[api.S.cur].id).toBe(VIVA[n - 1].piece);
      expect(api.S.aim).toEqual(api.S.redo[0].aim);
      expect(api.S.slip).toBeNull();
      check();
      api.redo();
      expect(sitting()).toEqual(after);
      expect(api.S.redo).toEqual([]);
      check();
    }
  });

  test('a reply to Claude is undone and redone like a move; the undo note takes no reply', () => {
    api.load(issue);
    api.act('ask', 'Why?');
    const answer = api.S.thread.findLast((e) => e.who === 'claude' && e.kind === 'reply')!;
    press('r');
    api.S.draft = 'Wrong page.';
    press('Enter', { inWords: true });
    expect(api.S.events.map((e) => e.move)).toEqual(['ask', 'reply']);
    api.undo();
    expect(api.S.events.map((e) => e.move)).toEqual(['ask']);
    expect(api.S.thread.some((e) => e.move === 'reply')).toBe(false);
    expect(api.S.thread.at(-1)!.lines).toEqual(['Undid: reply to Claude on H1.']);
    // r answers Claude's last answer, not the page's note.
    press('r');
    expect(api.S.reply?.to.t).toBe(answer.t);
    expect(api.S.reply?.to.lines).toEqual(answer.lines);
    press('Escape', { inWords: true });
    api.redo();
    expect(api.S.events.map((e) => e.move)).toEqual(['ask', 'reply']);
    expect(api.S.thread.findLast((e) => e.who === 'you')).toMatchObject({
      move: 'reply',
      words: 'Wrong page.',
    });
    // A new reply clears what redo holds.
    api.undo();
    press('r');
    api.S.draft = 'Another page.';
    press('Enter', { inWords: true });
    expect(api.S.redo).toEqual([]);
  });

  test("undo of a challenge's ruling puts the ribbon back", () => {
    play(2);
    expect(api.S.challenged).toBeNull();
    api.undo();
    expect(api.S.challenged).toBe('H1');
    expect(check()).toContain('<div class="d-ribbon"><b>Rule on H1</b>');
    // Undone past stale: what the amend made stale is fresh again.
    expect(q('R1').status).toBe('todo');
    expect(q('R1').wasStale).toBeUndefined();
  });

  test('undo of an accept goes back to the piece, and undoes what it also accepted', () => {
    api.load(issue);
    for (const id of ['H1', 'H2', 'R1']) {
      expect(api.S.pieces[api.S.cur].id).toBe(id);
      api.act('park');
    }
    api.act('accept', '', 'Tenet');
    expect(q('R1')).toMatchObject({ status: 'accepted', broughtBy: 'A1' });
    expect(api.S.pieces[api.S.cur].id).not.toBe('A1');
    api.undo();
    expect(api.S.pieces[api.S.cur].id).toBe('A1');
    expect(q('A1').status).toBe('todo');
    expect(q('R1').status).toBe('parked');
    expect(q('R1').broughtBy).toBeUndefined();
  });

  test('undo of a refutation brings back what it made moot', () => {
    api.load(issue);
    api.act('park');
    api.act('park');
    api.act('refute', 'No.');
    expect(q('A1').status).toBe('moot');
    api.undo();
    expect(q('A1').status).toBe('todo');
    expect(api.S.pieces[api.S.cur].id).toBe('R1');
  });

  test('undo past the close reopens the sitting', () => {
    play(VIVA.length);
    expect(api.S.done).toBe(true);
    press('u');
    expect(api.S.done).toBe(false);
    expect(api.S.pieces[api.S.cur].id).toBe('A3');
    expect(q('A3').status).toBe('todo');
    check();
    press('U');
    expect(api.S.done).toBe(true);
  });

  test('the keys: u and U, Cmd+Z and Cmd+Shift+Z; not in the words', () => {
    play(3);
    const mod = (shift: boolean) =>
      api.onKey({
        key: shift ? 'Z' : 'z',
        metaKey: true,
        shiftKey: shift,
        target: { closest: () => null },
        preventDefault() {},
      });
    press('u');
    expect(api.S.events).toHaveLength(2);
    mod(false);
    expect(api.S.events).toHaveLength(1);
    mod(true);
    expect(api.S.events).toHaveLength(2);
    press('U');
    expect(api.S.events).toHaveLength(3);
    press('a');
    press('u', { inWords: true });
    expect(api.S.events).toHaveLength(3);
  });

  test('a new move clears the redo stack; nothing to undo or redo changes nothing', () => {
    api.load(issue);
    api.undo();
    expect(api.S.events).toEqual([]);
    api.act('ask', 'Why?');
    api.undo();
    expect(api.S.redo).toHaveLength(1);
    api.act('ask', 'Why not?');
    expect(api.S.redo).toEqual([]);
    api.redo();
    expect(api.S.events.map((e) => e.words)).toEqual(['Why not?']);
  });

  test('the undo and redo buttons name what they would do, and are off with nothing', () => {
    api.load(issue);
    check();
    expect(el('replay').innerHTML).toContain(
      '<button data-undo disabled title="Nothing to undo (u)">',
    );
    expect(el('replay').innerHTML).toContain(
      '<button data-redo disabled title="Nothing to redo (U)">',
    );
    api.act('park');
    api.undo();
    check();
    expect(el('replay').innerHTML).toContain('<button data-redo title="Redo park on H1 (U)">');
    api.redo();
    check();
    expect(el('replay').innerHTML).toContain('<button data-undo title="Undo park on H1 (u)">');
  });
});

describe('the Shelf', () => {
  const fixtureShelf = () => {
    const shelf: { title: string; bodyFrom?: string; body?: string }[] = JSON.parse(
      read('./fixtures/shelf.json'),
    );
    return shelf.map((e) => {
      const body = e.bodyFrom ? fixture(e.bodyFrom).body : (e.body ?? '');
      return { ...e, body, ...readIssue({ title: e.title, body }) };
    });
  };
  const star = (number: number, x: number, y: number, more = {}) => ({
    number,
    x,
    y,
    title: `Question ${number}?`,
    state: 'open',
    status: 'frontier',
    conflict: false,
    ...more,
  });
  const sky = {
    width: 1000,
    height: 600,
    by: 'constellations',
    stars: [
      star(53, 200, 300),
      star(182, 600, 200, { constellation: 7 }),
      star(167, 700, 260, { state: 'closed', status: 'decided' }),
      star(5, 640, 240, { constellation: 7, status: 'blocked' }),
      star(6, 900, 500, { state: 'closed', status: 'decided' }),
    ],
    constellations: [{ number: 7, name: 'Attention', segments: [[182, 5]] }],
    art: '<g class="the-astrolabe-sky"/>',
    glyphs: {
      frontier: '<g class="al-glyph al-g-frontier"/>',
      blocked: '<g class="al-glyph al-g-blocked"/>',
    },
  };
  const asterisms = (h: string) =>
    Object.fromEntries(
      [
        ...h.matchAll(
          /<g class="sh-ast [^"]*"[^>]*><title>(✧#?\d*)[\s\S]*?(?=<g class="sh-ast |<\/svg>)/g,
        ),
      ].map((m) => [m[1], m[0]]),
    );

  test('a Shelf with nothing closed has no Closed section', () => {
    location.search = '?source=fixtures';
    api.setShelf(fixtureShelf().filter((i) => (i as { state?: string }).state !== 'closed'));
    api.setSky(sky);
    const sh = check();
    expect(sh).toContain('<h2>Open</h2>');
    expect(sh).not.toContain('<h2>Closed</h2>');
  });

  test('the fixture Shelf, as the server sends it', () => {
    location.search = '?source=fixtures';
    api.setShelf(fixtureShelf());
    api.setSky(sky);
    const sh = check();
    expect(sh).toContain('question map for #53 · reduced to a question');
    expect(sh).toContain('theory · passed with open objections');
    expect(sh).toContain('1 new term · 2 rules · 2 answers');
    // Every link is drawn, the rivals sharing #182 too.
    expect(sh.match(/class="sh-link /g) ?? []).toHaveLength(2);
    expect(sh).toContain('class="sh-link builds"');
    expect(sh).toContain('class="sh-link rival"');
    expect(sh).toMatch(/<li><b>✧#901 [^<]+<\/b>: ✧#902 builds on it/);
    expect(sh).toContain('<h2>Closed</h2>');
    // Closed as not planned is rejected.
    expect(sh).toMatch(/✧#904 Magic works like pressure[\s\S]*?rejected/);
  });

  test('the asterisms: claimed stars lit and spoked from a hub, shared stars ringed once per theory', () => {
    location.search = '?source=fixtures';
    api.setShelf(fixtureShelf());
    api.setSky(sky);
    const sh = check();
    const by = asterisms(sh);
    // The map claims #53 and opens its viva.
    expect(by['✧']).toContain('data-viva="example"');
    expect(by['✧']).toContain('#53 Question 53?');
    // #901 claims #182 and the closed #167: one hub, a spoke to each.
    expect(by['✧#901']).toContain('✧#901 Attention follows manifest force');
    expect(by['✧#901'].match(/class="hub"/g) ?? []).toHaveLength(1);
    expect(by['✧#901'].match(/class="spoke"/g) ?? []).toHaveLength(2);
    expect(by['✧#901']).toContain('#167 Question 167? (closed: decided)');
    expect(by['✧#901']).toContain('class="core gone"');
    expect(by['✧#901']).toMatch(/class="sh-ast promising mock"/);
    // #182 is shared with the rival map #903, which claims only it: #903's hub sits on the star in
    // place of a ring, and #901's ring goes round the hub.
    expect(by['✧#901']).toContain('#182 Question 182?. Claimed by ✧#901 and ✧#903');
    expect(by['✧#901']).toContain('<circle class="ring" r="15"/>');
    expect(by['✧#903']).toMatch(
      /<g transform="translate\(600 200\)"><title>#182 Question 182\?[^<]*<\/title><g class="hub">/,
    );
    expect(by['✧#903']).not.toContain('class="ring"');
    expect(by['✧#903']).not.toContain('class="spoke"');
    expect(by['✧#904']).toMatch(/class="sh-ast rejected mock closed"/);
    // A question map's hub is hollow, a theory's filled: maps carry the map class, theories don't.
    expect(by['✧']).toMatch(/class="sh-ast [^"]*\bmap"/);
    expect(by['✧#903']).toMatch(/class="sh-ast [^"]*\bmap"/);
    expect(by['✧#901']).not.toMatch(/class="sh-ast [^"]*\bmap"/);
    expect(sh).toContain('question map</span>');
    // Each asterism has one invisible bridge from its hub to its name, under the rest.
    for (const k of ['✧', '✧#901', '✧#902', '✧#903', '✧#904']) {
      expect(by[k].match(/<line class="bridge" [^>]*data-fit=/g) ?? []).toHaveLength(1);
      expect(by[k].indexOf('class="bridge"')).toBeLessThan(by[k].indexOf('class="hub"'));
    }
    // Questions no theory or map claims are dimmed; claimed ones are lit.
    expect(sh).toContain('.sh-sky .al-star { opacity: 0.3; filter: grayscale(1); }');
    expect(sh).toMatch(/\.sh-sky \.al-star\[data-n="182"\][^{]*\{ opacity: 1; filter: none; \}/);
    // Hubs grow at half the zoom's pace and names keep their size on screen, so the hub end of
    // each spoke and link, and each name, carries data-fit: its place plus offsets that follow
    // the sky's scale and the hubs'.
    for (const m of sh.matchAll(
      /<line class="spoke" x1="([\d.-]+)" y1="([\d.-]+)"[^>]*data-fit="([^"]+)"/g,
    )) {
      // The hub end: its place plus an offset per unit of the hubs' scale, which is in (0, 1].
      const [ax, ay, , , qx, qy] = m[3].split(' ').map(Number);
      const k = Math.abs(qx) > Math.abs(qy) ? (Number(m[1]) - ax) / qx : (Number(m[2]) - ay) / qy;
      expect(k).toBeGreaterThan(0);
      expect(k).toBeLessThanOrEqual(1);
    }
    expect(sh.match(/<line class="spoke"[^>]*data-fit=/g) ?? []).toHaveLength(2);
    expect(sh.match(/<g class="sh-link [^>]*><line [^>]*data-fit=/g) ?? []).toHaveLength(2);
    expect(sh.match(/<text class="sh-name" x="[^"]+" y="[^"]+" data-fit=/g) ?? []).toHaveLength(5);
    // The sky under them is the Astrolabe's, drawn by the server, in its clustering; the asterisms
    // draw no star of their own over an open claimed one, so its glyph shows its status.
    expect(sh).toMatch(
      /<div class="sh-sky astrolabe" data-cluster="constellations" data-settled="linked"><svg class="al-view-sky"/,
    );
    expect(sh.indexOf('the-astrolabe-sky')).toBeLessThan(sh.indexOf('class="sh-ast '));
    expect(sh).not.toContain('#6 Question 6?');
    expect(by['✧#901']).not.toMatch(/class="core"/);
    expect(sh).toContain('al-g-frontier');
    // Theories that claim nothing sit off the map.
    expect(sh).toContain('Off the map');
    expect(by['✧#902']).toContain('✧#902 claims no question');
  });

  test('without a sky, claimed questions sit off the map', () => {
    location.search = '?source=fixtures';
    api.setShelf(fixtureShelf());
    api.setSky({ error: 'no cache' });
    const sh = check();
    expect(sh).toContain('No sky: no cache');
    expect(sh.match(/class="core missing"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(sh).toContain('#182 MOCK What draws Attention? (not in the question cache)');
    expect(sh).toContain('class="sh-link builds"');
  });

  test('an empty Shelf says so', () => {
    location.search = '';
    api.setShelf([]);
    const sh = check();
    expect(sh).toContain('The shelf is empty');
    expect(sh).not.toMatch(/fixtures/);
  });
});

describe('the sky, as the server lays it out', () => {
  const question = (number: number, more: Partial<Question> = {}): Question => ({
    number,
    url: `https://github.com/TAGC/oneiros/issues/${number}`,
    kind: 'open',
    area: number % 2 ? 'Beliefs' : 'Memory',
    state: 'open',
    status: 'open',
    title: { en: `Question ${number}?` },
    text: { en: 'English.' },
    properties: {},
    blockedBy: [],
    underminedBy: [],
    ...more,
  });
  const list = [1, 2, 3, 4, 5].map((n) => question(n));
  list[2] = question(3, { state: 'closed', status: 'decided', blockedBy: [1] });
  list[3] = question(4, { kind: 'conflict' });

  test("draws the Astrolabe's night sky at the page's scale", () => {
    const sky = skyFrom(list);
    const astrolabe = layoutSky(chartQuestions(list, questionGraph(list), 'en'));
    expect(sky.art).toContain(
      `<g transform="scale(${Number((SKY_WIDTH / astrolabe.width).toFixed(6))})">`,
    );
    expect(sky.art).toContain('class="al-defs"');
    expect(sky.art).toContain('class="al-specks"');
    expect(sky.art).toContain('class="al-area-names"');
    expect(sky.art.match(/class="al-glyph /g)).toHaveLength(astrolabe.stars.length);
    // The stars are bare: the Shelf labels and links its own.
    expect(sky.art).not.toContain('<a ');
    expect(sky.art).not.toContain('al-label');
    expect(sky.glyphs.frontier).toContain('al-g-frontier');
  });

  test("every star sits where the Astrolabe's night sky puts it, scaled to the page", () => {
    const sky = skyFrom(list);
    const astrolabe = layoutSky(chartQuestions(list, questionGraph(list), 'en'));
    const k = SKY_WIDTH / astrolabe.width;
    expect(sky.width).toBe(SKY_WIDTH);
    expect(sky.by).toBe('areas');
    expect(sky.stars.map((s) => s.number).sort()).toEqual([1, 2, 3, 4, 5]);
    for (const s of sky.stars) {
      const at = astrolabe.stars.find((a) => a.number === s.number)!;
      expect(s.x).toBeCloseTo(at.x * k, 0);
      expect(s.y).toBeCloseTo(at.y * k, 0);
      expect(s.y).toBeLessThanOrEqual(sky.height);
    }
    const by = (n: number) => sky.stars.find((s) => s.number === n)!;
    expect(by(3)).toMatchObject({ state: 'closed', status: 'decided', title: 'Question 3?' });
    expect(by(4).conflict).toBe(true);
    expect(sky.constellations).toEqual([]);
  });

  test('no questions, no stars', () => {
    expect(skyFrom([])).toMatchObject({ stars: [], height: 0 });
  });
});

// Live replies: the page posts each move to the server and shows Claude's lines; a move with no
// reply applies nothing.
describe('live replies', () => {
  let posts: {
    url: string;
    body: Record<string, unknown> | null;
    headers?: Record<string, string>;
  }[];
  let reply: unknown;
  // What the server answers a restart with, when it answers.
  let restarted: Promise<unknown>;
  const settle = () => new Promise((r) => setImmediate(r));
  beforeEach(() => {
    posts = [];
    restarted = Promise.resolve({ ok: true });
    api.setFetch(async (url, init) => {
      posts.push({ url, body: init?.body ? JSON.parse(init.body) : null, headers: init?.headers });
      if (url.endsWith('/log')) return { json: () => Promise.resolve({ moves: [] }) };
      return { json: () => (url.endsWith('/restart') ? restarted : Promise.resolve(reply)) };
    });
    api.load(issue);
  });
  const moves = () => posts.filter((p) => p.url.endsWith('/move'));
  const logged = [
    {
      piece: 'H1',
      move: 'ask',
      words: 'Why?',
      conf: null,
      aim: null,
      t: '05:40',
      lines: ['✔ logged reply'],
    },
    {
      piece: 'H1',
      move: 'accept',
      words: '',
      conf: 'Notion',
      aim: null,
      t: '05:41',
      lines: ['✔ accepted'],
    },
  ];

  test('a sitting log on the server resumes the viva: no restart, the moves replayed', async () => {
    let log: unknown = { moves: logged };
    api.setFetch(async (url, init) => {
      posts.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      return {
        json: () =>
          Promise.resolve(
            url.endsWith('/log') ? log : url.endsWith('/restart') ? { ok: true } : reply,
          ),
      };
    });
    await api.resumeOrRestart();
    expect(posts.map((p) => p.url)).toEqual(['api/viva/example/log']);
    expect(q('H1').status).toBe('accepted');
    expect(q('H1').confidence).toBe('Notion');
    expect(api.S.pieces[api.S.cur].id).not.toBe('H1');
    const said = api.S.thread.find((e) => (e.lines ?? []).includes('✔ logged reply'))!;
    expect(said.t).toBe('05:40');
    expect(api.S.thread.at(-1)!.lines![0]).toMatch(/^Resumed from the sitting log: 2 moves\./);
    check();
    // No log: a fresh start, which forgets Claude's conversation.
    log = { moves: [] };
    posts = [];
    await api.resumeOrRestart();
    await settle();
    expect(posts.map((p) => p.url)).toEqual(['api/viva/example/log', 'api/viva/example/restart']);
    expect(q('H1').status).toBe('todo');
    // A log the server cannot give (an older server: 404, not JSON) restarts nothing.
    api.setFetch(async (url) => {
      posts.push({ url, body: null });
      return url.endsWith('/log')
        ? {
            status: 404,
            statusText: 'Not Found',
            json: () => Promise.reject(new Error('not JSON')),
          }
        : { json: () => Promise.resolve({ ok: true }) };
    });
    posts = [];
    await api.resumeOrRestart();
    await settle();
    expect(posts.map((p) => p.url)).toEqual(['api/viva/example/log']);
    expect(api.S.waiting).toBe(false);
    expect(api.S.thread.at(-1)!.lines![0]).toBe(
      'Could not read the sitting log: the server answered 404 Not Found. Nothing was thrown away.',
    );
  });

  test('a log that no longer fits the pieces replays only as far as it fits', () => {
    api.resume([{ ...logged[0], piece: 'R9' }, logged[1]]);
    expect(q('H1').status).toBe('todo');
    expect(api.S.thread.at(-1)!.lines![0]).toMatch(/^Resumed from the sitting log/);
  });

  test('a move sends its time and the line it aims at, for the log', async () => {
    reply = { lines: ['✔ ok'] };
    api.act('ask', 'timed');
    await settle();
    expect(moves()[0].body).toMatchObject({ move: 'ask', t: expect.stringMatching(/^\d\d:\d\d$/) });
  });

  test("a move sends the piece's statements as the page numbers them, for Claude's offers", async () => {
    reply = { lines: ['✔ ok'] };
    api.act('accept', '', 'Notion');
    await settle();
    api.act('accept', '', 'Notion');
    await settle();
    api.act('ask', 'numbered');
    await settle();
    expect(moves()[2].body).toMatchObject({
      piece: {
        id: 'R1',
        statements: [
          'Mood capacity caps a lobe only.',
          "Force from a spell that lands past the emotion's mood capacity joins the mood as Calm.",
        ],
      },
    });
  });

  test('a restart takes no move until the server has forgotten the old conversation', async () => {
    let answer!: (d: unknown) => void;
    restarted = new Promise((r) => (answer = r));
    reply = { lines: ['✔ after the restart'] };
    api.restart();
    expect(posts.at(-1)!.url).toBe('api/viva/example/restart');
    expect(posts.at(-1)!.headers).toEqual({ 'content-type': 'application/json' });
    expect(api.S.waiting).toBe(true);
    expect(check()).toContain('Claude is starting again');
    api.act('ask', 'too soon');
    expect(moves()).toHaveLength(0);
    answer({ ok: true });
    await settle();
    expect(api.S.waiting).toBe(false);
    api.act('ask', 'now');
    await settle();
    expect(moves()).toHaveLength(1);
    expect(api.S.thread.at(-1)!.lines).toEqual(['✔ after the restart']);
  });

  test('leaving while Claude answers drops the reply and restarts nothing', async () => {
    reply = { lines: ['✔ late'] };
    api.act('ask', 'leaving');
    const asked = api.S;
    expect(asked.waiting).toBe(true);
    await api.go(null);
    await settle();
    expect(posts.map((p) => p.url)).toEqual(['api/viva/example/move', 'api/sky', 'api/theories']);
    expect(asked.thread.some((e) => (e.lines ?? []).includes('✔ late'))).toBe(false);
  });

  test("opening a viva with no sitting log starts Claude's conversation again, and takes no move till then", async () => {
    let answer!: (d: unknown) => void;
    restarted = new Promise((r) => (answer = r));
    reply = issue;
    const opened = api.go('example');
    await settle();
    expect(posts.map((p) => p.url)).toEqual([
      'api/issue/example',
      'api/viva/example/log',
      'api/viva/example/restart',
    ]);
    expect(api.S.waiting).toBe(true);
    api.act('ask', 'too soon');
    expect(moves()).toHaveLength(0);
    answer({ ok: true });
    await opened;
    expect(api.S.waiting).toBe(false);
  });

  test('a restart the server refused says so', async () => {
    restarted = Promise.resolve({ error: 'wrong host' });
    api.restart();
    await settle();
    expect(api.S.waiting).toBe(false);
    expect(api.S.thread.at(-1)!.kind).toBe('error');
    expect(check()).toContain('The restart did not reach Claude: wrong host.');
  });

  test("Claude's lines are the reply", async () => {
    reply = { lines: ['✔ live reply', '❓ live second line'] };
    check();
    expect(el('replay').innerHTML).toMatch(/Live: Claude replies/);
    api.act('ask', 'live ask');
    // Claude is reading while the reply comes.
    expect(api.S.waiting).toBe(true);
    await settle();
    expect(posts[0].url).toBe('api/viva/example/move');
    const sent = posts[0].body as { move: string; words: string; piece: { id: string } };
    expect(sent.move).toBe('ask');
    expect(sent.words).toBe('live ask');
    expect(sent.piece.id).toBe('H1');
    const last = api.S.thread.at(-1)!;
    expect(api.S.waiting).toBe(false);
    expect(last.who).toBe('claude');
    expect(last.lines![0]).toBe('✔ live reply');
    expect(api.S.thread.some((e) => /canned/.test((e.lines ?? []).join()))).toBe(false);
    check();
  });

  test("Claude's lines render as Markdown, escaped first", async () => {
    reply = {
      lines: [
        '✔ "Maximum" means **Coherence**, see `coherence.md:34`, *only* that.',
        '<b>raw</b> stays text',
      ],
    };
    api.act('ask', 'markdown ask');
    await settle();
    const h = check();
    expect(h).toContain(
      'means <b>Coherence</b>, see <code>coherence.md:34</code>, <i>only</i> that.',
    );
    // A short quote, straight or curly, stays inline.
    expect(h).toContain('✔ <q class="q">Maximum</q> means');
    expect(h).toContain('&lt;b&gt;raw&lt;/b&gt; stays text');
    expect(h).not.toContain('**Coherence**');
  });

  test('a quoted passage is a block of its own; its closing stop goes with it', async () => {
    reply = {
      lines: [
        "✔ Coherence (Tenet): “A will's maximum is the material of every memory and belief it holds.”. Next.",
      ],
    };
    api.act('ask', 'quote ask');
    await settle();
    expect(check()).toContain(
      '✔ <blockquote class="bq">A will\'s maximum is the material of every memory and belief it holds.<span class="src">Coherence (Tenet)</span></blockquote> Next.',
    );
  });

  test("a passage's linked source moves under it", async () => {
    reply = {
      lines: [
        '✔ It caps force. [Force](https://tagc.github.io/oneiros/wiki/force/) (Tenet): "A will\'s total force is capped by its maximum Coherence."',
      ],
    };
    api.act('ask', 'source ask');
    await settle();
    expect(check()).toContain(
      '✔ It caps force. <blockquote class="bq">A will\'s total force is capped by its maximum Coherence.<span class="src"><a href="https://tagc.github.io/oneiros/wiki/force/" target="_blank" rel="noopener">Force</a> (Tenet)</span></blockquote>',
    );
  });

  test("a quoted passage keeps a question's mark", async () => {
    reply = { lines: ['➡️ Restate H1 as “Falling maximum Coherence never causes an outburst”?'] };
    api.act('ask', 'quote ask');
    await settle();
    expect(check()).toContain(
      'Restate H1 as <blockquote class="bq">Falling maximum Coherence never causes an outburst <span class="mute">?</span></blockquote>',
    );
  });

  test('only links to the hosted wiki render as links', async () => {
    reply = {
      lines: [
        '✔ [Force](https://tagc.github.io/oneiros/wiki/force/) (Tenet), not [this](https://example.com/x)',
      ],
    };
    api.act('ask', 'link ask');
    await settle();
    const h = check();
    expect(h).toContain(
      '<a href="https://tagc.github.io/oneiros/wiki/force/" target="_blank" rel="noopener">Force</a> (Tenet)',
    );
    expect(h).toContain('not [this](https://example.com/x)');
  });

  test("Claude's offers of new wording become offer cards; a resume rebuilds them", async () => {
    api.setFetch(undefined);
    play(5);
    api.setFetch(async (url, init) => {
      posts.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      return { json: () => Promise.resolve(reply) };
    });
    reply = {
      lines: [
        '✔ a page agrees.',
        '➡️ Offer S2: “Force landing past it joins the mood as Calm.”',
        'Offer S1: "Mood capacity caps one lobe."',
        'Offer S2: "A second offer on S2 stays a line."',
        'Offer S9: "No such statement."',
      ],
    };
    api.act('ask', 'Say it plainer?');
    await settle();
    const offers = api.S.thread.filter((e) => e.kind === 'offer' && e.piece === 'R1');
    expect(offers.map((e) => [e.n, e.words])).toEqual([
      [2, 'Force landing past it joins the mood as Calm.'],
      [1, 'Mood capacity caps one lobe.'],
    ]);
    const reply1 = api.S.thread.findLast((e) => e.kind === 'reply')!;
    expect(reply1.lines).toEqual([
      '✔ a page agrees.',
      'Offer S2: "A second offer on S2 stays a line."',
      'Offer S9: "No such statement."',
    ]);
    const h = check();
    expect(h).toContain('offer · reword S2</span>');
    expect(h).toContain('“Force landing past it joins the mood as Calm.”');
    expect(h).toContain('Claude’s words, not yours yet.');
    // The sitting log keeps the raw lines: replayed, they make the same offers.
    const log = [
      { piece: 'H1', move: 'challenge', words: 'No.', conf: null, aim: null, lines: ['✘ no'] },
      { piece: 'H1', move: 'stand', words: '', conf: null, aim: null, lines: ['Stands.'] },
      {
        piece: 'H1',
        move: 'ask',
        words: 'Plainer?',
        conf: null,
        aim: { label: 'Statement 1', text: 'x' },
        lines: ['Offer S1: "A lobe is an amount of force, capped by mood capacity."'],
      },
    ];
    api.resume(log);
    expect(
      api.S.thread.filter((e) => e.kind === 'offer').map((e) => [e.piece, e.n, e.words]),
    ).toEqual([['H1', 1, 'A lobe is an amount of force, capped by mood capacity.']]);
    check();
  });

  test('a reply carries what it answers; a "Corrected." answer strikes it', async () => {
    reply = { lines: ['✔ first answer'] };
    api.act('ask', 'Why?');
    await settle();
    const answered = api.S.thread.findLast((e) => e.kind === 'reply')!;
    press('r');
    api.S.draft = 'That is the wrong page.';
    reply = { lines: ['Corrected.', '✔ second answer'] };
    press('Enter', { inWords: true });
    await settle();
    expect(moves()[1].body).toMatchObject({
      move: 'reply',
      words: 'That is the wrong page.',
      piece: { id: 'H1' },
      aim: null,
      to: { t: answered.t, lines: ['✔ first answer'] },
    });
    expect(answered.correctedAt).toBeDefined();
    const fix = api.S.thread.at(-1)!;
    expect(fix).toMatchObject({ corrected: true, lines: ['✔ second answer'] });
    const h = check();
    expect(h).toContain('<div class="d-claude was">');
    expect(h).toContain(' · CORRECTED BELOW</span>');
    expect(h).toContain('<span class="d-fixed">corrected</span><div>✔ second answer</div>');
    expect(h).not.toContain('<div>Corrected.</div>');
    expect(q('H1').status).toBe('todo');
  });

  test('a failed reply to Claude keeps its words in the slip', async () => {
    reply = { lines: ['✔ first answer'] };
    api.act('ask', 'Why?');
    await settle();
    press('r');
    api.S.draft = 'Wrong.';
    reply = { error: 'boom' };
    press('Enter', { inWords: true });
    await settle();
    expect(api.S.thread.at(-2)).toMatchObject({ kind: 'unsent', move: 'reply' });
    expect(api.S.reply).not.toBeNull();
    expect(api.S.draft).toBe('Wrong.');
    expect(api.S.events.map((e) => e.move)).toEqual(['ask']);
    check();
  });

  test('a resumed log with a reply replays it', () => {
    api.resume([
      { ...logged[0], lines: ['✔ first answer'] },
      {
        piece: 'H1',
        move: 'reply',
        words: 'Not that page.',
        conf: null,
        aim: null,
        t: '05:41',
        lines: ['Corrected.', '✔ second answer'],
        to: '05:40',
      },
      logged[1],
    ]);
    expect(api.S.thread.find((e) => e.move === 'reply')).toMatchObject({
      who: 'you',
      words: 'Not that page.',
      to: '05:40',
    });
    expect(api.S.thread.find((e) => (e.lines ?? []).includes('✔ first answer'))!.correctedAt).toBe(
      '05:41',
    );
    expect(api.S.events.map((e) => e.move)).toEqual(['ask', 'reply', 'accept']);
    expect(api.S.log.map((e) => e.move)).toEqual(['ask', 'accept']);
    expect(q('H1').status).toBe('accepted');
    expect(api.S.thread.at(-1)!.lines![0]).toMatch(
      /^Resumed from the sitting log: 2 moves, 1 reply to Claude\./,
    );
    // The resume note is the page's, not Claude's: nothing to reply to on the next piece yet.
    press('r');
    expect(api.S.reply).toBeNull();
    check();
  });

  test('a failed reply applies nothing, and keeps the move to send again', async () => {
    reply = { error: 'boom' };
    api.act('refute', 'No.');
    await settle();
    expect((posts[0].body as { reach: { moot?: unknown } }).reach.moot).toBeDefined();
    expect(api.S.pieces[0].status).toBe('todo');
    expect(api.S.cur).toBe(0);
    expect(api.S.thread.at(-1)!.kind).toBe('error');
    expect(api.S.thread.at(-1)!.lines![0]).toMatch(/boom/);
    expect(api.S.thread.at(-2)!.kind).toBe('unsent');
    // The words back in their slip, ready to send again.
    expect(api.S.slip?.move).toBe('refute');
    expect(api.S.draft).toBe('No.');
    check();
  });

  test('undo after a reload: the server takes the move off its log first, then the page', async () => {
    api.resume(logged);
    expect(q('H1').status).toBe('accepted');
    reply = { undone: logged[1] };
    api.undo();
    expect(api.S.waiting).toBe(true);
    await settle();
    expect(posts.at(-1)).toMatchObject({ url: 'api/viva/example/undo', body: {} });
    expect(q('H1').status).toBe('todo');
    expect(api.S.events).toEqual([logged[0]]);
    // No "Resumed" note on a replay for undo.
    expect(api.S.thread.some((e) => /^Resumed/.test(e.lines?.[0] ?? ''))).toBe(false);
    expect(api.S.thread.at(-1)!.lines).toEqual(['Undid: accept on H1.']);
    // Redo sends the move back with Claude's stored reply, and asks Claude nothing.
    reply = { ok: true };
    api.redo();
    await settle();
    expect(posts.at(-1)).toMatchObject({
      url: 'api/viva/example/redo',
      body: { entry: logged[1] },
    });
    expect(moves()).toHaveLength(0);
    expect(q('H1')).toMatchObject({ status: 'accepted', confidence: 'Notion' });
    check();
  });

  test('an undo the server refused changes nothing, and says so', async () => {
    api.resume(logged);
    reply = { error: 'Claude is still answering the last move' };
    api.undo();
    await settle();
    expect(q('H1').status).toBe('accepted');
    expect(api.S.events).toHaveLength(2);
    expect(api.S.thread.at(-1)).toMatchObject({
      kind: 'error',
      lines: [
        'Could not undo accept on H1: Claude is still answering the last move.',
        'Nothing changed.',
      ],
    });
  });

  test('no undo while Claude is reading', async () => {
    api.resume(logged.slice(0, 1));
    let answer!: (v: unknown) => void;
    reply = new Promise((r) => (answer = r));
    api.act('ask', 'And?');
    api.undo();
    press('u');
    expect(posts.filter((p) => p.url.endsWith('/undo'))).toHaveLength(0);
    answer({ lines: ['✔ and'] });
    await settle();
    expect(api.S.events).toHaveLength(2);
    // Its time is the move's, as the sitting log keeps it.
    expect(api.S.events[1].t).toBe((moves()[0].body as { t: string }).t);
  });

  test('a reply that comes after a restart belongs to the old viva', async () => {
    reply = { lines: ['✔ late'] };
    api.act('refute', 'No.');
    api.reset();
    await settle();
    expect(api.S.pieces[0].status).toBe('todo');
    expect(api.S.thread.some((e) => (e.lines ?? []).includes('✔ late'))).toBe(false);
  });
});

// The server itself, started on a spare port, with a stub claude that answers after a pause and
// its conversations in a folder of its own.
describe('the server', () => {
  let proc: Bun.Subprocess<'ignore', 'pipe', 'inherit'>;
  let base: string;
  const tmp = mkdtempSync(join(tmpdir(), 'lectern-'));
  const sessions = join(tmp, 'sessions');
  const stub = join(tmp, 'claude');
  // The stub keeps the arguments of its last run, and every prompt it is given, one JSON line
  // each, so a test can read what Claude was told.
  const argsFile = join(tmp, 'args.json');
  const prompts = join(tmp, 'prompts.jsonl');
  writeFileSync(
    stub,
    `#!${process.execPath}\nawait Bun.write(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\nrequire('node:fs').appendFileSync(${JSON.stringify(prompts)}, JSON.stringify(process.argv[3]) + '\\n');\nawait Bun.sleep(300);\nconsole.log(JSON.stringify({ result: '✔ stub reply' }));\n`,
  );
  const lastPrompt = () => JSON.parse(readFileSync(prompts, 'utf8').trim().split('\n').at(-1)!);
  chmodSync(stub, 0o755);
  beforeAll(async () => {
    proc = Bun.spawn(['bun', new URL('./serve.ts', import.meta.url).pathname], {
      // No test ever reaches the real claude.
      env: { ...process.env, PORT: '0', LECTERN_CLAUDE: stub, LECTERN_SESSIONS: sessions },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'inherit',
    });
    const reader = proc.stdout.getReader();
    let out = '';
    while (!/Lectern on \S+/.test(out)) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`the server did not start: ${out}`);
      out += new TextDecoder().decode(value);
    }
    reader.releaseLock();
    base = out.match(/Lectern on (http:\/\/[^/\s]+)/)![1];
  });
  afterAll(() => {
    proc.kill();
    rmSync(tmp, { recursive: true, force: true });
  });
  const viva = (action: string, body: unknown = {}) =>
    fetch(`${base}/api/viva/example/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const aMove = { move: 'ask', words: 'Why?', piece: { id: 'H1', kind: 'held' } };
  const saved = () => existsSync(join(sessions, 'example.json'));

  test('a restart during a move: the move saves nothing, and the next one is taken', async () => {
    expect(await viva('move', aMove)).toEqual({ status: 200, lines: ['✔ stub reply'] });
    expect(saved()).toBe(true);
    expect(await viva('restart')).toEqual({ status: 200, ok: true });
    expect(saved()).toBe(false);
    // A first turn, and a restart while it is in hand: before claude spawns, or after.
    for (const wait of [0, 100]) {
      const move = viva('move', aMove);
      await Bun.sleep(wait);
      const restart = viva('restart');
      expect(await move).toEqual({ status: 502, error: 'stopped by a restart' });
      expect(await restart).toEqual({ status: 200, ok: true });
      expect(saved()).toBe(false);
    }
    // A move straight after the restart is not refused as busy.
    expect((await viva('move', aMove)).status).toBe(200);
    expect(saved()).toBe(true);
  });

  test('the sitting log: each answered move is logged, served back, and cleared by a restart', async () => {
    const log = () => fetch(`${base}/api/viva/example/log`).then((r) => r.json());
    await viva('restart');
    expect(await log()).toEqual({ moves: [] });
    const aimed = { ...aMove, t: '05:40', aim: { label: 'Statement 1', text: 'x', line: 0 } };
    expect((await viva('move', aimed)).status).toBe(200);
    expect(await log()).toEqual({
      moves: [
        {
          piece: 'H1',
          move: 'ask',
          words: 'Why?',
          conf: null,
          aim: aimed.aim,
          t: '05:40',
          lines: ['✔ stub reply'],
        },
      ],
    });
    expect((await viva('move', aMove)).status).toBe(200);
    expect((await log()).moves).toHaveLength(2);
    await viva('restart');
    expect(await log()).toEqual({ moves: [] });
    expect((await fetch(`${base}/api/viva/Bad%20Ref/log`)).status).toBe(400);
  });

  test('a question issue is served in English for its hover card; anything else is not', async () => {
    const get = (n: number) =>
      fetch(`${base}/api/question/${n}`).then(async (r) => ({
        status: r.status,
        ...(await r.json()),
      }));
    expect((await get(99999)).status).toBe(404);
    // The cache is pulled, not committed: check its shape only where it is.
    if (existsSync('.questions/71.md') && existsSync('.questions/132.md')) {
      // No Context: the title alone.
      expect(await get(71)).toMatchObject({
        number: 71,
        title: 'What lowers a mood, apart from spending?',
        context: [],
      });
      const card = await get(132);
      expect(card.context).toHaveLength(1);
      expect(card.context[0]).toMatch(/^Casting's lead, its infobox/);
    }
  });

  test("a move's prompt gives the piece's worked case before its source lines", async () => {
    await viva('restart');
    const piece = {
      id: 'H2',
      kind: 'held',
      says: 'X.',
      play: 'Joy 30; it fades to 20.',
      lines: [{ word: 'from', ref: 'Mood (Tenet)' }],
    };
    expect((await viva('move', { ...aMove, piece })).status).toBe(200);
    expect(lastPrompt()).toContain('How it plays: Joy 30; it fades to 20.\nIts source lines:');
    expect((await viva('move', aMove)).status).toBe(200);
    expect(lastPrompt()).not.toContain('How it plays');
    await viva('restart');
  });

  test("a reply to Claude: its prompt quotes the answer, and the log keeps the answer's time", async () => {
    const log = () => fetch(`${base}/api/viva/example/log`).then((r) => r.json());
    const args = (): string[] => JSON.parse(readFileSync(argsFile, 'utf8'));
    await viva('restart');
    expect((await viva('move', aMove)).status).toBe(200);
    const system = args()[args().indexOf('--append-system-prompt') + 1];
    expect(system).toContain('begin your answer with a line of its own, exactly: Corrected.');
    const reply = {
      move: 'reply',
      words: 'That is the wrong page.',
      t: '05:42',
      piece: { id: 'H1', kind: 'held', statements: ['A lobe is capped.'] },
      to: { t: '05:41', lines: ['✔ stub reply', '❓ not said: x'] },
      challenged: true,
    };
    expect(await viva('move', reply)).toEqual({ status: 200, lines: ['✔ stub reply'] });
    const prompt = args()[1];
    expect(prompt).toStartWith('Reply: the designer replies to your answer at 05:41.');
    expect(prompt).toContain('This is not a move on the theory');
    expect(prompt).toContain('<answer>\n✔ stub reply\n❓ not said: x\n</answer>');
    expect(prompt).toContain('<words>\nThat is the wrong page.\n</words>');
    expect(prompt).toContain('  S1: A lobe is capped.');
    expect(prompt).toContain("The designer's ruling on their challenge is still to come.");
    expect(prompt).not.toContain('Move:');
    const { moves } = await log();
    expect(moves[0].to).toBeUndefined();
    expect(moves[1]).toEqual({
      piece: 'H1',
      move: 'reply',
      words: 'That is the wrong page.',
      conf: null,
      aim: null,
      t: '05:42',
      lines: ['✔ stub reply'],
      to: '05:41',
    });
  });

  test('undo and redo: the log trimmed and put back, the withdrawn moves told to Claude once', async () => {
    const log = () => fetch(`${base}/api/viva/example/log`).then((r) => r.json());
    const withdrawn = () =>
      JSON.parse(readFileSync(join(sessions, 'example.json'), 'utf8')).withdrawn ?? [];
    await viva('restart');
    expect(await viva('undo')).toEqual({ status: 409, error: 'Nothing to undo' });
    await viva('move', { ...aMove, t: '05:40' });
    await viva('move', { ...aMove, words: 'And then?', t: '05:41' });
    const [first, second] = (await log()).moves;
    expect(await viva('undo')).toEqual({ status: 200, undone: second });
    expect((await log()).moves).toEqual([first]);
    expect(withdrawn()).toEqual([second]);
    // Redo puts back only the last move undone.
    expect((await viva('redo', { entry: first })).status).toBe(409);
    expect(await viva('redo', { entry: second })).toEqual({ status: 200, ok: true });
    expect((await log()).moves).toEqual([first, second]);
    expect(withdrawn()).toEqual([]);
    // Undone, then a new move: Claude hears of the withdrawn move once, and it cannot come back.
    await viva('undo');
    await viva('move', { ...aMove, words: 'Instead?', t: '05:42' });
    expect(lastPrompt()).toStartWith(
      'The designer withdrew these moves and your replies to them. Treat them as never made:\n  - H1, ask: "And then?"\n\nMove: ask',
    );
    expect(withdrawn()).toEqual([]);
    expect((await viva('redo', { entry: second })).status).toBe(409);
    await viva('move', aMove);
    expect(lastPrompt()).toStartWith('Move: ask');
    // A restart forgets what was withdrawn with the rest.
    await viva('undo');
    expect(withdrawn()).toHaveLength(1);
    await viva('restart');
    expect(saved()).toBe(false);
    // Not while a move is in hand.
    const move = viva('move', aMove);
    await Bun.sleep(50);
    expect(await viva('undo')).toEqual({
      status: 409,
      error: 'Claude is still answering the last move',
    });
    await move;
    expect((await log()).moves).toHaveLength(1);
  });

  test('the page and its icon; any other path is 404', async () => {
    const page = await fetch(`${base}/?issue=example`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<link rel="icon" href="favicon.svg"');
    const icon = await fetch(`${base}/favicon.svg`);
    expect(icon.status).toBe(200);
    expect(icon.headers.get('content-type')).toBe('image/svg+xml');
    expect(await icon.text()).toStartWith('<svg');
    for (const path of ['/favicon.ico', '/index.html', '/api/nothing'])
      expect((await fetch(`${base}${path}`)).status).toBe(404);
  });

  test('only its own page may use it: host, origin and content type', async () => {
    const port = new URL(base).port;
    const get = (host: string) => fetch(`${base}/api/issue/example`, { headers: { host } });
    expect((await get('evil.test')).status).toBe(403);
    expect((await get(`evil.test:${port}`)).status).toBe(403);
    expect((await get(`localhost:${port}`)).status).toBe(200);
    expect((await get(`127.0.0.1:${port}`)).status).toBe(200);
    const post = (action: string, headers: Record<string, string>) =>
      fetch(`${base}/api/viva/lectern-test/${action}`, { method: 'POST', headers, body: '{}' });
    const json = { 'content-type': 'application/json' };
    expect((await post('move', { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post('move', {})).status).toBe(415);
    expect((await post('move', { ...json, origin: 'http://evil.test' })).status).toBe(403);
    expect((await post('restart', { ...json, origin: `http://localhost:${port}` })).status).toBe(
      200,
    );
  });
});
