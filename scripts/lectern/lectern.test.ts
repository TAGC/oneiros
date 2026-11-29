// Runs the page script under a minimal DOM stub, with no server: the pieces as the server reads
// them (pieces.ts), the sky the Shelf draws on (sky.ts), a viva through every move, free play from
// every point of it, the Shelf, and the live and canned replies.
import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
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
  knocked?: PageLine[];
};
interface Aim {
  label: string;
  text: string;
  line?: number;
}
interface Entry {
  who: string;
  kind: string;
  words?: string;
  aim?: Aim | null;
  lines?: string[];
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
  move: string | null;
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
type Fetch = (url: string, init?: { body?: string }) => Promise<{ json(): Promise<unknown> }>;
interface Page {
  load(issue: Issue): void;
  reset(): void;
  act(move: string, words?: string, conf?: string | null): void;
  openAcceptD(): void;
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
const location = { search: '?issue=example', href: 'http://x/?issue=example' };
const stubs = {
  document: {
    getElementById: (id: string) => (['words', 'msgs'].includes(id) ? null : el(id)),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  },
  location,
  history: { replaceState() {} },
  setTimeout: (f: () => void) => f(),
  window: { scrollTo() {} },
};
// No server: fetch starts undefined, so the page skips its own loading; the live checks set it.
const boot = new Function(
  ...Object.keys(stubs),
  `let fetch;\n${src}\n;return { load, reset, act, openAcceptD, shelfView, render, dStage, vivaComment, parseRecord, mapOrder,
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
    expect(by('A1').by).toMatch(/Occam/);
    expect(by('A2').bill).toMatch(/^Costs in play: /);
    for (const p of parsed) for (const l of p.lines) expect(l.ref + l.text).not.toMatch(/\]\(|\*/);
    expect(issue.head).toEqual({ map: true, maps: '#53', verdict: 'Reduced to a question' });
    expect(issue.links).toEqual([]);
    expect(issue.claims).toEqual([53]);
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
    expect(by('A1').objection).toEqual({
      who: 'Occam, rounds 2 and 3',
      text: expect.stringMatching(/^Reading A2 answers\. A count from the text/),
      answer: expect.stringMatching(
        /^conceded: "Rival-2 answers #170[\s\S]*a map and not a theory$/,
      ),
    });
    expect(by('A2').objection).toBeUndefined();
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
    expect(by('R2').objection).toEqual({
      who: 'Exploiter',
      text: 'it hides every held feeling. MOCK. Hold everything and nothing notices you.',
      answer: 'conceded: MOCK. A real cost of R2',
    });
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

  test('aiming at one of two lines with one label lights only that one', () => {
    play(0);
    api.S.aim = { label: '✔ from Mood (Tenet)', text: 'x', line: 0 };
    expect(check().match(/class="d-ev aimed/g) ?? []).toHaveLength(1);
  });

  test('the accept dialog pre-selects no confidence', () => {
    play(3);
    api.openAcceptD();
    expect(el('modal').innerHTML).not.toMatch(/checked/);
    expect(el('modal').innerHTML).toMatch(/disabled>accept/);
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
    expect(check()).toMatch(/Recorded on the issue[\s\S]*?H1[\s\S]*?Landed/);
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
  };
  const asterisms = (h: string) =>
    Object.fromEntries(
      [
        ...h.matchAll(
          /<g class="sh-ast [^"]*"[^>]*><title>(✧#?\d*)[\s\S]*?(?=<g class="sh-ast |<\/svg>)/g,
        ),
      ].map((m) => [m[1], m[0]]),
    );

  test('the fixture Shelf, as the server sends it', () => {
    location.search = '?source=fixtures';
    api.setShelf(fixtureShelf());
    api.setSky(sky);
    const sh = check();
    expect(sh).toContain('question map for #53 · reduced to a question');
    expect(sh).toContain('theory · passed with open objections');
    expect(sh).toContain('1 new term · 2 rules · 2 answers');
    // The rivals share #182, so only the builds-on link is drawn.
    expect(sh.match(/class="sh-link /g) ?? []).toHaveLength(1);
    expect(sh).toContain('class="sh-link builds"');
    expect(sh).toMatch(/<li><b>✧#901 [^<]+<\/b>: ✧#902 builds on it/);
    // Closed as not planned is rejected.
    expect(sh).toMatch(/✧#904 Magic works like pressure[\s\S]*?rejected/);
  });

  test('the asterisms: claimed stars lit and joined, shared stars ringed once per theory', () => {
    location.search = '?source=fixtures';
    api.setShelf(fixtureShelf());
    api.setSky(sky);
    const sh = check();
    const by = asterisms(sh);
    // The map claims #53 and opens its viva.
    expect(by['✧']).toContain('data-viva="example"');
    expect(by['✧']).toContain('#53 Question 53?');
    // #901 claims #182 and the closed #167, joined by one line.
    expect(by['✧#901']).toContain('✧#901 Attention follows manifest force');
    expect(by['✧#901'].match(/class="edge"/g) ?? []).toHaveLength(1);
    expect(by['✧#901']).toContain('#167 Question 167? (closed: decided)');
    expect(by['✧#901']).toContain('class="core gone"');
    expect(by['✧#901']).toMatch(/class="sh-ast promising mock"/);
    // #182 is shared with the rival map #903: each draws its own ring round it.
    expect(by['✧#901']).toContain('#182 Question 182?. Claimed by ✧#901 and ✧#903');
    expect(by['✧#901']).toContain('<circle class="ring" r="5.5"/>');
    expect(by['✧#903']).toContain('<circle class="ring" r="9"/>');
    expect(by['✧#904']).toMatch(/class="sh-ast rejected mock closed"/);
    // Unclaimed open questions are dim; closed unclaimed ones are not drawn.
    expect(sh).toContain('<g class="sh-dim blocked" transform="translate(640 240)">');
    expect(sh).not.toContain('#6 Question 6?');
    expect(sh).toContain('<g class="sh-cons"><title>Attention</title>');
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
// reply applies nothing. ?fake=1 keeps the canned replies even with a server.
describe('live replies', () => {
  let posts: { url: string; body: Record<string, unknown> | null }[];
  let reply: unknown;
  const settle = () => new Promise((r) => setImmediate(r));
  beforeEach(() => {
    posts = [];
    api.setFetch(async (url, init) => {
      posts.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      return { json: async () => reply };
    });
    api.load(issue);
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
    expect(api.S.move).toBe('refute');
    check();
  });

  test('a reply that comes after a restart belongs to the old viva', async () => {
    reply = { lines: ['✔ late'] };
    api.act('refute', 'No.');
    api.reset();
    await settle();
    expect(api.S.pieces[0].status).toBe('todo');
    expect(api.S.thread.some((e) => (e.lines ?? []).includes('✔ late'))).toBe(false);
  });

  test('?fake=1 keeps canned replies', () => {
    location.search = '?issue=example&fake=1';
    api.act('ask', 'rehearsal ask');
    expect(posts).toHaveLength(0);
    expect(api.S.thread.at(-1)!.lines!.join()).toMatch(/canned/);
    check();
    expect(el('replay').innerHTML).toMatch(/Rehearsal/);
  });
});
