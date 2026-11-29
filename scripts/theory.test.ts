import { describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { parseTheory, type Theory } from '../src/lib/theories/theory-format';
import { fakeGitHub } from './github-fake';
import { publishTheory, quoteSources, readTheory } from './theory';

const plan: Theory = {
  kind: 'theory',
  title: 'A small theory',
  verdict: 'passed',
  relations: { rivals: [3], buildsOn: [4] },
  account: 'Attention goes to the strongest [force](https://tagc.github.io/oneiros/wiki/force/).',
  play: 'The guards turn towards the rage.',
  answers: [
    {
      issue: 1,
      title: 'What draws Attention?',
      answer: 'The strongest force.',
      sources: [{ word: 'needs', source: '✧#4 R1' }],
    },
  ],
  weaknesses: [
    { weakness: 'One.', mitigation: 'M1.' },
    { weakness: 'Two.', mitigation: 'M2.' },
    { weakness: 'Three.', mitigation: 'M3.' },
  ],
  defence: {
    rounds: [{ reported: 1, standing: 0, patched: 0, conceded: 0, rebutted: 0, attacks: [] }],
    tally: 'Unchanged.',
  },
  judging: {
    scores: [{ evidence: 4, reach: 3, parsimony: 4, play: 4, theme: 3 }],
    notes: 'One judge.',
  },
};

function setup() {
  const github = fakeGitHub({
    issues: [
      { number: 1, title: 'What draws Attention?', labels: ['kind:open'] },
      { number: 2, title: 'Not a theory', labels: ['kind:open'] },
      { number: 3, title: '✧ A rival', labels: ['kind:theory'] },
      { number: 4, title: '✧ A base', labels: ['kind:theory'] },
    ],
  });
  const out: string[] = [];
  const log = (line: string) => out.push(line);
  return { github, out, log, slugs: new Set(['force']), sources: quoteSources(github) };
}

describe('publishing a theory', () => {
  test('a dry run prints the body and writes nothing', () => {
    const { github, out, log, slugs, sources } = setup();
    expect(publishTheory(github, stringify(plan), { live: false, log, slugs, sources })).toBe(true);
    expect(out[0]).toBe('✧ A small theory');
    expect(out.join('\n')).toContain('**Relations:** Rival of ✧#3; builds on ✧#4.');
    expect(out.at(-1)).toBe('Dry run: would open a new theory issue. Add --live to open it.');
    expect(github.writes).toEqual([]);
  });

  test('a live run opens the issue and links back from its relations', () => {
    const { github, log, slugs, sources } = setup();
    expect(publishTheory(github, stringify(plan), { live: true, log, slugs, sources })).toBe(true);
    expect(github.writes).toEqual([
      'create #5 "✧ A small theory" labelled kind:theory',
      'comment on #3',
      'comment on #4',
    ]);
    const issue = github.issueText(5);
    expect(parseTheory(issue)).toEqual({ doc: plan, problems: [] });
  });

  test('a plan with problems writes nothing', () => {
    const { github, out, log, slugs, sources } = setup();
    const bad = {
      ...plan,
      answers: [],
      account: 'See [x](https://tagc.github.io/oneiros/wiki/nowhere/).',
    };
    expect(publishTheory(github, stringify(bad), { live: true, log, slugs, sources })).toBe(false);
    expect(out).toContain('error: answers: a theory settles at least one question');
    expect(out).toContain('error: link: no wiki page "nowhere"');
    expect(github.writes).toEqual([]);
  });

  test('a misquote, a wrong status or a missing page writes nothing', () => {
    const { github, out, log, slugs, sources } = setup();
    github.comment(1, 'The designer said: "the strongest force wins".');
    const cited = (source: string, text: string) => ({ word: 'from' as const, source, text });
    const misquoted = {
      ...plan,
      answers: [
        {
          ...plan.answers![0]!,
          sources: [
            cited(
              'Outburst (Tenet)',
              '"An outburst is what happens to force above your mood capacity that you have not spent."',
            ),
            cited(
              'Outburst (Tenet)',
              '"An outburst is what happens to all force above your mood capacity."',
            ),
            cited('Outburst (Dogma)', 'a restatement'),
            cited('Nowhere at all (Tenet)', 'a restatement'),
            cited('closed #1', '"the strongest force wins"'),
            cited('closed #1', '"the weakest force wins"'),
          ],
        },
      ],
    };
    expect(publishTheory(github, stringify(misquoted), { live: true, log, slugs, sources })).toBe(
      false,
    );
    expect(out.filter((l) => l.startsWith('error:'))).toEqual([
      'error: #1, from Outburst (Tenet): "An outburst is what happens to all force above your mood capacity." is not in Outburst (Tenet), word for word',
      'error: #1, from Outburst (Dogma): Outburst is a Tenet, not a Dogma',
      'error: #1, from Nowhere at all (Tenet): there is no page "Nowhere at all"',
      'error: #1, from closed #1: "the weakest force wins" is not in closed #1, word for word',
    ]);
    expect(github.writes).toEqual(['comment on #1']);
  });

  test('a value YAML reads as a map or a boolean is a problem, not a crash', () => {
    const { github, out, log, slugs, sources } = setup();
    const yaml = stringify(plan).replace(
      'weaknesses:',
      'opens:\n  - Does the cap bind eating: yes or no?\nlead: true\nweaknesses:',
    );
    expect(publishTheory(github, yaml, { live: true, log, slugs, sources })).toBe(false);
    expect(out).toContain('error: open: must be text');
    expect(out).toContain('error: lead: must be text');
    expect(github.writes).toEqual([]);
  });

  test('replacing an issue edits only a theory issue', () => {
    const { github, out, log, slugs, sources } = setup();
    expect(
      publishTheory(github, stringify(plan), { live: true, issue: 3, log, slugs, sources }),
    ).toBe(true);
    expect(github.writes).toEqual(['edit #3 title and body']);
    expect(
      publishTheory(github, stringify(plan), { live: true, issue: 2, log, slugs, sources }),
    ).toBe(false);
    expect(out).toContain('error: #2 is not labelled kind:theory');
    expect(github.writes).toEqual(['edit #3 title and body']);
  });
});

describe('reading a theory', () => {
  test('gives back the plan it was published from', () => {
    const { github, log, slugs, sources } = setup();
    publishTheory(github, stringify(plan), { live: true, log, slugs, sources });
    const { plan: text, problems } = readTheory(github, '5');
    expect(problems).toEqual([]);
    expect(text).toBe(stringify(plan).trim());
  });

  test('a body file that departs from the format lists every departure', () => {
    const { github } = setup();
    const { problems } = readTheory(github, 'body.md', () => 'Just some text.\n');
    expect(problems).toContain('first line: not the format\'s first line: "Just some text."');
  });
});
