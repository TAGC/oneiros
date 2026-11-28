// PROTOTYPE test, throwaway. Runs the page script under a minimal DOM stub, with no server.
// Run: node scripts/lectern-prototype/test.cjs
// It loads fixtures/example.md as the server would serve it, checks the parse, plays a viva
// through every move, tries free play from every point of it, and renders the fixture Shelf.
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const src = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];
const md = fs.readFileSync(__dirname + '/fixtures/example.md', 'utf8');
const shelf = JSON.parse(fs.readFileSync(__dirname + '/fixtures/shelf.json', 'utf8'));

const els = {};
const el = (id) =>
  (els[id] ??= {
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
  });
global.document = {
  getElementById: (id) => (['words', 'msgs'].includes(id) ? null : el(id)),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
};
global.location = { search: '?issue=example', href: 'http://x/?issue=example' };
global.history = { replaceState() {} };
global.setTimeout = (f) => f();
global.window = { scrollTo() {} };
// No server: the page skips its own loading, and the test loads the fixture itself.
globalThis.fetch = undefined;
const run = new Function(
  src +
    '\n;return { load, reset, act, openAcceptD, parseIssue, parseHeader, shelfView, render, dStage, vivaComment, parseRecord,' +
    ' setShelf: (v) => { SHELF = v; }, get S() { return S; }, get THEORY() { return THEORY; } };',
);
const api = run();
const errs = [];
const expect = (cond, what) => {
  if (!cond) errs.push(what);
};
const title = md.match(/title:\s*(.+?)\s*-->/)[1];
const issue = { ref: 'example', number: null, title, body: md, url: null, fixture: true };

// The issue, parsed.
const parsed = api.parseIssue(md);
const ids = parsed.map((p) => p.id).join(' ');
expect(ids === 'H1 H2 R1 R2 R3 A1 A2 A3', `parse: ids ${ids}`);
const by = (id) => parsed.find((p) => p.id === id) ?? {};
expect(by('R1').needs?.join() === 'H1', 'parse: R1 rests on H1');
expect(by('R2').needs?.join() === 'H2', 'parse: R2 rests on H2');
expect(by('A1').needs?.join() === 'R1', 'parse: A1 needs R1');
expect(by('R2').objection && by('R3').objection, 'parse: open objections attach to R2 and R3');
expect(
  by('R3').lines?.some((l) => l.ref === 'Mood capacity (Tenet)'),
  'parse: R3 has its Mood capacity line',
);
expect(
  by('H2').lines?.some((l) => l.word === 'open'),
  'parse: H2 keeps its ❓ line',
);
expect(by('A1').play && by('A2').bill, 'parse: readings keep how it plays and the bill');
expect(
  parsed.every((p) => p.lines.every((l) => !/\]\(|\*/.test(l.ref + l.text))),
  'parse: markdown left in lines',
);
const head = api.parseHeader(md);
expect(
  head.map && head.maps === '#53' && head.verdict === 'Reduced to a question',
  `parse: header ${JSON.stringify(head)}`,
);
console.log(
  parsed
    .map(
      (p) =>
        `${p.id.padEnd(4)} ${p.kind.padEnd(8)} lines ${p.lines.length} needs [${p.needs}]${p.objection ? ' ⚔' : ''}`,
    )
    .join('\n'),
);

const check = (label) => {
  api.render();
  const h = el('app').innerHTML;
  if (/undefined|NaN|\[object Object\]/.test(h)) errs.push(`${label}: bad token in HTML`);
  if (h.includes('—')) errs.push(`${label}: em dash`);
  return h;
};

// A viva through every move. Each step names the piece it expects to be current.
const lineOf = (ref) => api.S.pieces[api.S.cur].lines.findIndex((l) => l.ref === ref);
const VIVA = [
  {
    piece: 'H1',
    move: 'challenge',
    words: 'A lobe is a motion, not an amount.',
    aim: () => ({ label: 'Statement 1', text: 'x' }),
  },
  { piece: 'H1', move: 'amend', words: 'A lobe is how much of the will moves that way.' },
  { piece: 'H2', move: 'ask', words: 'Walk me through a Fear memory.' },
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
  { piece: 'A3', move: 'park' },
  { piece: 'R2', move: 'park' },
  {
    piece: 'R3',
    move: 'correct',
    words: 'I never confirmed that account.',
    aim: () => ({ label: 'line', text: 'x', line: lineOf('Mood capacity (Tenet)') }),
  },
  { piece: 'R3', move: 'refute', words: 'It rests on an account I never agreed.' },
];
const play = (n) => {
  api.load(issue);
  for (let i = 0; i < n; i++) {
    const s = VIVA[i];
    const at = api.S.pieces[api.S.cur]?.id;
    if (at !== s.piece) throw new Error(`step ${i}: expected ${s.piece}, at ${at}`);
    if (s.aim) api.S.aim = s.aim();
    api.act(s.move, s.words ?? '', s.conf ?? null);
  }
};

// A map is examined like a thesis: what held, then each answer after its rules; leftovers last.
api.load(issue);
expect(
  api.S.pieces.map((p) => p.id).join(' ') === 'H1 H2 R1 A1 A2 A3 R2 R3',
  `order: ${api.S.pieces.map((p) => p.id).join(' ')}`,
);
expect(
  api.S.pieces.map((p) => p.group ?? '-').join(' ') === '- - A1 A1 A2 A3 loose loose',
  `groups: ${api.S.pieces.map((p) => p.group ?? '-').join(' ')}`,
);
expect(
  /Coherence damage/.test(api.S.pieces.find((p) => p.id === 'A3').missing ?? ''),
  'A3 shows its missing rule',
);
const board = check('grouped board');
expect(
  /class="d-grp">A1<[\s\S]*?R1[\s\S]*?class="d-grp">A2</.test(board) &&
    board.includes('needed by no answer') &&
    board.includes('R?'),
  'board: groups, the loose group and R?',
);

// The whole viva, then its close.
play(VIVA.length);
const S = api.S;
const st = (id) => S.pieces.find((p) => p.id === id).status;
expect(S.done, 'viva: not closed after the last move');
expect(st('H1') === 'amended' && st('H2') === 'accepted', 'viva: H1 amended, H2 accepted');
expect(
  S.pieces.find((p) => p.id === 'R1').wasStale && S.pieces.find((p) => p.id === 'A1').wasStale,
  'viva: amending H1 makes R1 and A1 stale',
);
expect(st('R1') === 'parked' && st('A1') === 'leaned', 'viva: stale R1 parked, A1 leaned');
expect(
  S.pieces.find((p) => p.id === 'R3').knocked?.[0]?.ref === 'Mood capacity (Tenet)',
  'viva: the aimed correction knocks out the Mood capacity line',
);
expect(st('R3') === 'refuted', 'viva: R3 refuted');
const close = check('close');
for (const want of [
  '## Pieces',
  '**A1. It rests as Calm.**',
  '&gt; It rests on an account I never agreed.',
  'Went stale in this viva: R1, A1',
  'Strike through, not deleted: R3',
  'Mark &quot;Amended by the designer&quot;: H1',
  'there is nowhere to post it',
])
  expect(close.includes(want), `close: missing ${want}`);
S.afterRound = true;
check('close after the round');

// Free play from every point: an aimed ask, a challenge, a ruling, then whatever closes the piece.
for (let n = 0; n <= VIVA.length; n++) {
  try {
    play(n);
    check(`step ${n}`);
    const S = api.S;
    if (S.done || S.challenged) continue;
    S.aim = { label: 'Statement 1', text: 'x' };
    api.act('ask', 'free ask');
    const lastYou = [...S.thread].reverse().find((m) => m.who === 'you');
    if (lastYou.words !== 'free ask' || lastYou.aim?.label !== 'Statement 1')
      errs.push(`step ${n}: aim or words not kept apart`);
    api.act('challenge', 'free challenge');
    if (S.challenged !== S.pieces[S.cur].id)
      errs.push(`step ${n}: challenge did not wait for a ruling`);
    check(`step ${n} after challenge`);
    api.act('stand');
    const p = S.pieces[S.cur];
    if (p.status === 'stale') {
      api.act('accept', '', 'Tenet');
      if (p.status === 'accepted') errs.push(`step ${n}: stale piece accepted`);
      api.act('lean', 'free lean');
    } else api.act('park');
    check(`step ${n} free play`);
  } catch (e) {
    errs.push(`step ${n}: ${e.stack}`);
  }
}

// H1's first two lines share a label: aiming at one must light up only that one.
play(0);
api.S.aim = { label: '✔ from Mood (Tenet)', text: 'x', line: 0 };
expect(
  (check('aim one of two same-labelled lines').match(/class="d-ev aimed/g) ?? []).length === 1,
  'aim: two lines with one label both lit',
);

// The accept dialog must not pre-select a confidence.
play(3);
api.openAcceptD();
expect(!/checked/.test(el('modal').innerHTML), 'accept dialog pre-selects a confidence');
expect(
  /disabled>accept/.test(el('modal').innerHTML),
  'accept not disabled before a confidence is chosen',
);

// An issue that already had a viva: its record comes back as stages, not as a fresh start.
const fromJson = (name) => {
  const j = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/${name}.json`, 'utf8'));
  return { ...j, ref: name, number: null, body: md, url: null, fixture: true };
};
api.load(fromJson('example-posted'));
{
  const S = api.S;
  const q = (id) => S.pieces.find((p) => p.id === id);
  const stage = (id) => api.dStage(q(id));
  expect(
    q('H1').status === 'amended' && q('H2').status === 'accepted' && q('H2').confidence === 'Tenet',
    'record: H1 amended, H2 accepted at Tenet',
  );
  expect(q('R3').status === 'refuted', 'record: R3 refuted');
  expect(
    ['H1', 'H2', 'R3'].every((id) => stage(id) === 'recorded'),
    `record: H1 H2 R3 at Recorded, got ${['H1', 'H2', 'R3'].map(stage)}`,
  );
  expect(
    q('R1').status === 'stale' && q('A1').status === 'stale',
    'record: R1 and A1 come back stale',
  );
  expect(
    ['R2', 'A2', 'A3'].every((id) => q(id).status === 'todo'),
    'record: parked pieces come back to the viva',
  );
  expect(
    S.pieces[S.cur].id === 'R1' && !S.done,
    `record: the viva starts at R1, not ${S.pieces[S.cur]?.id}`,
  );
  const h = check('posted issue');
  expect(
    /Recorded on the issue[\s\S]*?H1[\s\S]*?Landed/.test(h),
    'record: H1 drawn under Recorded',
  );
}
api.load(fromJson('example-landed'));
{
  const q = (id) => api.S.pieces.find((p) => p.id === id);
  expect(
    api.dStage(q('H1')) === 'landed' && api.dStage(q('H2')) === 'landed',
    'landed: accepted and amended pieces land when the issue closes as completed',
  );
  expect(api.dStage(q('R3')) === 'recorded', 'landed: a struck piece stays at Recorded');
  check('landed issue');
}

// A theory, not a question map: new terms, new rules and answers by issue number.
const tmd = fs.readFileSync(__dirname + '/fixtures/theory-example.md', 'utf8');
const tp = api.parseIssue(tmd);
const tby = (id) => tp.find((p) => p.id === id) ?? {};
expect(
  tp.map((p) => p.id).join(' ') === 'pull R1 R2 #182 #167',
  `theory: ids ${tp.map((p) => p.id).join(' ')}`,
);
expect(
  tp.map((p) => p.kind).join(' ') === 'term rule rule answer answer',
  `theory: kinds ${tp.map((p) => p.kind).join(' ')}`,
);
expect(/How strongly/.test(tby('pull').says ?? ''), 'theory: the term keeps its definition');
expect(
  tby('#182').needs?.join() === 'R1' && tby('#167').needs?.join() === 'R2',
  'theory: answers need their rules',
);
expect(
  /strongest manifest force/.test(tby('#182').says ?? '') &&
    /What draws Attention/.test(tby('#182').title ?? ''),
  'theory: an answer keeps its title and its answer',
);
expect(tby('#167').lines?.length === 2, 'theory: #167 keeps its two source lines');
expect(tby('R2').objection, 'theory: the open objection attaches to R2');
const th = api.parseHeader(tmd);
expect(
  !th.map && th.verdict === 'Passed with open objections',
  `theory: header ${JSON.stringify(th)}`,
);
api.load({
  ref: 'theory-example',
  number: null,
  title: '✧ MOCK',
  body: tmd,
  url: null,
  fixture: true,
});
{
  const S = api.S;
  const q = (id) => S.pieces.find((p) => p.id === id);
  expect(
    /Why no existing term fits/.test(check('theory at the start')),
    'theory: the term shows why no existing term fits',
  );
  api.act('accept', '', 'Notion'); // pull
  api.act('park'); // R1
  api.act('refute', 'No.'); // R2: #167 needs it, so it goes moot
  expect(q('#167').status === 'moot', 'theory: refuting R2 makes #167 moot');
  api.act('accept', '', 'Tenet'); // #182 brings R1 with it
  expect(
    q('#182').status === 'accepted' && q('R1').status === 'accepted',
    'theory: accepting #182 accepts R1',
  );
  expect(S.done, 'theory: the viva closes');
  const draft = api.vivaComment();
  check('theory close');
  // The draft, posted, must read back as the same record.
  const rec = api.parseRecord([draft]);
  const got = Object.entries(rec.pieces)
    .map(([id, r]) => `${id}:${r.status}`)
    .sort()
    .join(' ');
  expect(
    got === '#182:accepted R1:accepted R2:refuted pull:accepted',
    `theory: record round trip ${got}`,
  );
}

// The Shelf, from the fixture, as the server sends it (bodyFrom filled in).
global.location.search = '?source=fixtures';
api.setShelf(
  shelf.map((e) =>
    e.bodyFrom
      ? { ...e, body: fs.readFileSync(`${__dirname}/fixtures/${e.bodyFrom}.md`, 'utf8') }
      : e,
  ),
);
const sh = check('shelf');
expect(sh.includes('question map for #53 · reduced to a question'), 'shelf: Calm map meta');
expect(
  sh.includes('theory · passed with open objections') &&
    sh.includes('1 new term · 2 rules · 2 answers'),
  'shelf: theory meta',
);
expect(
  (sh.match(/class="sh-edge /g) ?? []).length === 2,
  'shelf: one rival and one builds-on edge',
);
expect(
  /<li><b>✧#901 [^<]+<\/b>: ✧#902 builds on it/.test(sh),
  'shelf: #901 first, with #902 building on it',
);
expect(
  /✧#904 Magic works like pressure[\s\S]*?rejected/.test(sh),
  'shelf: closed not planned is rejected',
);
global.location.search = '';
api.setShelf([]);
expect(
  check('empty shelf').includes('The shelf is empty') && !/fixtures/.test(el('app').innerHTML),
  'shelf: empty message',
);

console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'All checks passed.');
process.exit(errs.length ? 1 : 0);
