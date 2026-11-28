// PROTOTYPE test, throwaway. Runs the page script under a minimal DOM stub.
// Run: node scripts/lectern-prototype/test.cjs [smooth|real]
// For the illustrated viva (smooth) it parses example-issue.md first, as the page does when served.
// Then it replays every step, tries free play after each, and checks the accept dialog.
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const src = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];
const md = fs.readFileSync(__dirname + '/example-issue.md', 'utf8');
const script = process.argv[2] || 'smooth';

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
global.location = { search: '?script=' + script, href: 'http://x/' };
global.history = { replaceState() {} };
global.setTimeout = (f) => f();
global.window = { scrollTo() {} };
const run = new Function(
  src +
    '\n;return { replayTo, act, openAcceptD, parseIssue, setParsed: (v) => { PARSED = v; }, get S() { return S; }, SCRIPT };',
);
const api = run();
const errs = [];

// The issue, parsed.
const parsed = api.parseIssue(md);
const ids = parsed.map((p) => p.id).join(' ');
if (ids !== 'H1 H2 R1 R2 R3 A1 A2 A3') errs.push(`parsed ids: ${ids}`);
const by = (id) => parsed.find((p) => p.id === id) ?? {};
const expect = (cond, what) => {
  if (!cond) errs.push(`parse: ${what}`);
};
expect(by('R1').needs?.join() === 'H1', 'R1 rests on H1');
expect(by('R2').needs?.join() === 'H2', 'R2 rests on H2');
expect(by('A1').needs?.join() === 'R1', 'A1 needs R1');
expect(by('R2').objection && by('R3').objection, 'open objections attach to R2 and R3');
expect(
  by('R3').lines?.some((l) => l.ref === 'Mood capacity (Tenet)'),
  'R3 has its Mood capacity line',
);
expect(
  by('H2').lines?.some((l) => l.word === 'open'),
  'H2 keeps its ❓ line',
);
expect(by('A1').play && by('A2').bill, 'readings keep how it plays and the bill');
expect(
  parsed.every((p) => p.lines.every((l) => !/\]\(|\*/.test(l.ref + l.text))),
  'no markdown left in lines',
);
console.log(
  parsed
    .map(
      (p) =>
        `${p.id.padEnd(8)} ${p.kind.padEnd(8)} lines ${p.lines.length} needs [${p.needs}]${p.objection ? ' ⚔' : ''}`,
    )
    .join('\n'),
);
if (script === 'smooth') api.setParsed(parsed);

const check = (label) => {
  const h = el('app').innerHTML;
  if (/undefined|NaN|\[object Object\]/.test(h)) errs.push(`${label}: bad token in HTML`);
  if (h.includes('—')) errs.push(`${label}: em dash`);
  return h;
};
for (let n = 0; n <= api.SCRIPT.length; n++) {
  try {
    api.replayTo(n);
    check(`step ${n}`);
    const S = api.S;
    if (
      script === 'smooth' &&
      n === 0 &&
      !S.pieces.filter((p) => p.kind !== 'side').every((p) => p.fromIssue)
    )
      errs.push('pieces not built from the issue');
    // Free play from this step: an aimed ask, a challenge, a ruling, then whatever closes the piece.
    if (!S.done && !S.challenged) {
      S.aim = { label: 'Statement 1', text: 'x' };
      api.act('ask', 'free ask');
      const lastYou = [...S.thread].reverse().find((m) => m.who === 'you');
      if (lastYou.words !== 'free ask' || lastYou.aim?.label !== 'Statement 1')
        errs.push(`step ${n}: aim or words not kept apart`);
      api.act('challenge', 'free challenge');
      if (S.challenged !== S.pieces[S.cur].id)
        errs.push(`step ${n}: challenge did not wait for ruling`);
      check(`step ${n} after challenge`);
      api.act('stand');
      const p = S.pieces[S.cur];
      if (p.status === 'stale') {
        api.act('accept', '', 'Tenet');
        if (p.status === 'accepted') errs.push(`step ${n}: stale piece accepted`);
        api.act('lean', 'free lean');
      } else api.act('park');
      check(`step ${n} free play`);
    }
  } catch (e) {
    errs.push(`step ${n}: ${e.stack}`);
  }
}
// The R3 correction must knock out the line it aims at.
if (script === 'smooth') {
  api.replayTo(api.SCRIPT.findIndex((s) => s.piece === 'R3' && s.move === 'correct') + 1);
  if (!api.S.pieces.find((p) => p.id === 'R3').knocked?.length)
    errs.push('R3 correction knocked nothing out');
}
// The accept dialog must not pre-select a confidence.
api.replayTo(script === 'real' ? 3 : 2);
api.openAcceptD();
if (/checked/.test(el('modal').innerHTML)) errs.push('accept dialog pre-selects a confidence');
if (!/disabled>accept/.test(el('modal').innerHTML))
  errs.push('accept not disabled before a confidence is chosen');
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : `All checks passed (${script}).`);
process.exit(errs.length ? 1 : 0);
