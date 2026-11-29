import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  LEGEND,
  parseTheory,
  type QuestionMap,
  renderTheory,
  type Theory,
  type TheoryDoc,
  validateTheory,
} from './theory-format';

const defence = {
  notes: 'Examiners: Canon, Exploiter and Occam.',
  rounds: [
    {
      reported: 6,
      standing: 3,
      patched: 1,
      conceded: 1,
      rebutted: 1,
      attacks: ['R2 hid every held feeling. Conceded: R2 narrowed.'],
    },
    { reported: 2, standing: 0, patched: 0, conceded: 0, rebutted: 0, attacks: [] },
  ],
  tally: 'Rules 2 → 2, terms 1 → 1, earned answers 2 → 2.',
};

const judging = {
  scores: [
    { evidence: 4, reach: 3, parsimony: 4, play: 4, theme: 3 },
    { evidence: 4, reach: 4, parsimony: 3, play: 4, theme: 4 },
    { evidence: 3, reach: 3, parsimony: 4, play: 3, theme: 4 },
  ],
  notes: 'The judges agreed.\n\nTotals: this theory 54, the runner-up 50.',
};

const theory: Theory = {
  kind: 'theory',
  title: 'Attention follows manifest force',
  verdict: 'passed with open objections',
  lead: 'Only one answer (#182) still depends on this theory.',
  relations: { rivals: [903], note: 'Both claim #182.' },
  account: 'Attention goes to the strongest manifest force in reach.\n\nHeld feeling draws none.',
  play: 'A creature rages in the next room; the guards turn towards it.',
  terms: [
    {
      term: 'pull',
      definition:
        'How strongly a will draws [Attention](https://tagc.github.io/oneiros/wiki/attention/).',
      why: 'No term names the draw itself.',
    },
  ],
  rules: [
    {
      rule: 'Attention goes to the strongest manifest force in reach.',
      sources: [
        { word: 'from', source: 'Attention (Tenet)', text: '"a quote"' },
        { word: 'stretches', source: 'closed #53', text: 'read for creatures too' },
      ],
      why: 'One rule replaces three open questions.',
    },
    {
      rule: 'Held feeling draws no Attention.',
      sources: [
        { word: 'needs', source: 'R1' },
        {
          word: 'overturns',
          source:
            '[Held and manifest](https://tagc.github.io/oneiros/wiki/held-and-manifest/) (Tenet)',
          text: '"a line"',
        },
      ],
      why: 'It falls out of R1.',
    },
  ],
  answers: [
    {
      issue: 182,
      title: 'What draws Attention?',
      answer: 'The strongest manifest force in reach (R1).',
      sources: [{ word: 'needs', source: 'R1' }],
      ticked: true,
    },
    {
      issue: 167,
      title: 'Does hidden feeling draw Attention?',
      answer: 'No (R2).',
      sources: [{ word: 'needs', source: 'R2' }],
      struck: true,
    },
  ],
  opens: ['No page says whether pull falls with distance.'],
  objections: [
    {
      against: 'R2',
      title: 'it hides every held feeling',
      by: 'Exploiter, round 2',
      proof: 'Hold everything and nothing notices you.',
      answer: { move: 'conceded', text: 'A real cost of R2.' },
    },
  ],
  weaknesses: [{ weakness: 'Distance is not said.', mitigation: 'An Open.' }],
  rulings: [
    {
      words: 'Attention is about what shows.',
      where: 'hunch, 27 Nov 2026',
      reading: ['Held force does not show.'],
    },
  ],
  judgement: 'Take R1 now. Least sure of R2.',
  defence,
  judging,
};

const map: QuestionMap = {
  kind: 'map',
  title: 'The fallen cap',
  verdict: 'reduced to a question',
  maps: {
    issue: 170,
    question: "what happens when burning would put a will's force above its maximum Coherence",
  },
  relations: {},
  held: [
    {
      claim: 'The maximum never causes an outburst.',
      sources: [
        {
          word: 'from',
          source: 'closed #53 (Notion)',
          text: '"only that outside contribution bursts"',
        },
        { word: 'stretches', source: 'Outburst (Tenet)', text: 'read as outside force only' },
      ],
    },
    {
      claim: 'Your own feeling above a fallen mood capacity is Calm.',
      sources: [{ word: 'from', source: 'Mood (Tenet)', text: '"The unpinched rest is Calm"' }],
    },
  ],
  rules: [
    {
      rule: "A will's own force never stands above its maximum Coherence.",
      sources: [{ word: 'stretches', source: 'Force (Tenet)', text: '"capped by its maximum"' }],
      why: 'The maximum then bounds force.',
    },
  ],
  readings: [
    {
      name: 'The surplus leaves at once',
      says: 'Any surplus leaves at once as ambient emotion.',
      by: 'the theorycrafter; "at once" from Occam, round 1',
      play: 'Fed full, you recount a Joy memory and a faint haze hangs round you.',
      sources: [
        { word: 'needs', source: 'R1' },
        { word: 'overturns', source: 'Burning (Tenet)', text: 'in part' },
      ],
      gains: 'The maximum really bounds a will.',
      costs: 'Every will at its maximum sheds force constantly.',
    },
    {
      name: 'The maximum caps eating only',
      says: 'Nothing leaves when the maximum falls.',
      by: 'Occam, round 1',
      play: 'Fed full, you burn a Fear bead that fits: your ring grows.',
      sources: [{ word: 'stretches', source: 'Coherence (Tenet)', text: '"caps the total force"' }],
      costs: 'Nothing bounds a will once spells raise it.',
      ticked: true,
    },
  ],
  objections: [
    {
      against: 'A1',
      title: 'A2 answers #170 for less',
      by: 'Occam, rounds 2 and 3',
      proof:
        'A count from the text: A1 costs one new rule and nine overturns; A2 costs one stretch.',
      answer: { move: 'conceded', text: 'Rival-2 answers #170 at a lower bill.' },
    },
  ],
  judgement:
    'Take the firm layer first.\n\nChoose A1 only if a will holding many times its maximum is wrong.',
  opens: ['No page says whether force in Calm can be spent.'],
  defence: { ...defence, counterTheory: 'A2, by Occam in round 1.', lastWord: 'One concession.' },
  judging,
};

describe('rendering', () => {
  test('a question map follows step 7', () => {
    const { title, body } = renderTheory(map);
    expect(title).toBe('✧ The fallen cap');
    const lines = body.split('\n');
    expect(lines[0]).toBe(
      "A **question map** for #170, Claude's suggestion and not a decision: the settled pages do not decide what happens when burning would put a will's force above its maximum Coherence. Defence: reduced to a question, after two rounds.",
    );
    expect(lines[2]).toBe(LEGEND);
    expect(lines[4]).toBe('**Relations:** Independent.');
    expect(body).toContain(
      '- **H1.** The maximum never causes an outburst.\n  - ✔ *from* closed #53 (Notion): "only that outside contribution bursts"',
    );
    expect(body).toContain('- [ ] **A1. The surplus leaves at once.** Any surplus');
    expect(body).toContain('- [x] **A2. The maximum caps eating only.**');
    expect(body).toContain('  - 🔗 *needs* R1\n  - ✘ *overturns* Burning (Tenet): in part');
    expect(body).toContain(
      '- ⚔ **Against A1: A2 answers #170 for less.** *(Occam, rounds 2 and 3)* A count',
    );
    expect(body).toContain('  - *Author, conceded:* Rival-2');
    expect(body).toContain('- ❓ No page says whether force in Calm can be spent.');
    expect(body).toContain('| 1 | 4 | 3 | 4 | 4 | 3 | 18 |');
    expect(body.trimEnd().split('\n').at(-1)).toBe(
      'Tick the reading you favour, comment, or ask for a viva.',
    );
  });

  test('a theory names its relations, strikes and ticks', () => {
    const { body } = renderTheory(theory);
    expect(body.split('\n')[0]).toBe(
      "A **theory**, Claude's suggestion and not a decision. Defence: passed with open objections, after two rounds. Only one answer (#182) still depends on this theory.",
    );
    expect(body).toContain('**Relations:** Rival of ✧#903. Both claim #182.');
    expect(body).toContain('- [x] **#182** What draws Attention?\n  - *Answer:* The strongest');
    expect(body).toContain('- [ ] ~~**#167** Does hidden feeling draw Attention?~~');
    expect(body).toContain('- **_pull_.** How strongly');
    expect(body).toContain('  - *Why:* One rule replaces three open questions.');
  });

  test('a hunch quotes the designer and the empty sections say None', () => {
    const hunch: Theory = {
      ...theory,
      hunch: 'Attention is what shows.\n\nNothing else.',
      judging: undefined,
      terms: [],
      rules: [],
    };
    const { body } = renderTheory(hunch);
    expect(body.split('\n')[0]).toStartWith(
      "A **theory**, from the designer's hunch, written up and defended by Claude, and not a decision.",
    );
    expect(body).toContain(
      "### The designer's words\n\n> Attention is what shows.\n>\n> Nothing else.\n\n### Claude's write-up",
    );
    expect(body).toContain('## New terms\n\nNone.');
    expect(body).toContain('## New rules\n\nNone.');
    expect(body).not.toContain('Judging');
  });

  test('relations of several kinds', () => {
    const { body } = renderTheory({ ...theory, relations: { rivals: [1, 2, 3], buildsOn: [4] } });
    expect(body).toContain('**Relations:** Rival of ✧#1, ✧#2 and ✧#3; builds on ✧#4.');
  });
});

describe('reading a rendered theory gives the same theory', () => {
  const roundTrip = (doc: TheoryDoc) => {
    const result = parseTheory(renderTheory(doc));
    expect(result.problems).toEqual([]);
    return result.doc;
  };

  test('for a question map', () => {
    expect(roundTrip(map)).toEqual(map);
  });

  test('for a theory', () => {
    expect(roundTrip(theory)).toEqual(theory);
  });

  test('for a hunch of either kind', () => {
    const { judging: _, ...rest } = theory;
    const hunchTheory: Theory = { ...rest, hunch: 'Attention is what shows.\n\nNothing else.' };
    expect(roundTrip(hunchTheory)).toEqual(hunchTheory);
    const { judging: __, ...mapRest } = map;
    const hunchMap: QuestionMap = { ...mapRest, hunch: 'The cap is for eating.' };
    expect(roundTrip(hunchMap)).toEqual(hunchMap);
  });

  test('for a theory with no terms, rules, objections or extras', () => {
    const plain: Theory = {
      kind: 'theory',
      title: 'A small theory',
      verdict: 'passed',
      relations: { buildsOn: [12] },
      account: 'One line.',
      play: 'One moment.',
      answers: [
        { issue: 5, title: 'Q?', answer: 'Yes.', sources: [{ word: 'needs', source: '✧#12 R3' }] },
      ],
      weaknesses: [
        { weakness: 'One.', mitigation: 'M1.' },
        { weakness: 'Two.', mitigation: 'M2.' },
        { weakness: 'Three.', mitigation: 'M3.' },
      ],
      defence: {
        rounds: [{ reported: 0, standing: 0, patched: 0, conceded: 0, rebutted: 0, attacks: [] }],
        tally: 'Unchanged.',
      },
      judging,
    };
    expect(roundTrip(plain)).toEqual(plain);
    expect(renderTheory(plain).body).toContain('after one round.');
  });

  test('rendering what was read gives the same body', () => {
    for (const doc of [map, theory]) {
      const once = renderTheory(doc);
      expect(renderTheory(parseTheory(once).doc!)).toEqual(once);
    }
  });
});

describe('validating', () => {
  test('sound theories have no problems', () => {
    expect(validateTheory(map)).toEqual([]);
    expect(validateTheory(theory)).toEqual([]);
  });

  test('a source line must name a page with its status, or a closed issue', () => {
    const bad: QuestionMap = {
      ...map,
      held: [{ claim: 'X.', sources: [{ word: 'from', source: 'Mood', text: 'no status' }] }],
    };
    expect(validateTheory(bad)).toContain(
      'H1, from Mood: the source is "<page> (<status>)" or "closed #<N>"',
    );
  });

  test('a needs line must name a rule that exists, or a theory it builds on', () => {
    const bad: Theory = {
      ...theory,
      answers: [
        {
          issue: 1,
          title: 'Q',
          answer: 'A.',
          sources: [
            { word: 'needs', source: 'R9' },
            { word: 'needs', source: '✧#77 R1' },
            { word: 'needs', source: 'the first rule' },
          ],
        },
      ],
    };
    const problems = validateTheory(bad);
    expect(problems).toContain('#1, needs R9: there is no R9');
    expect(problems).toContain('#1, needs ✧#77 R1: ✧#77 is not under "builds on" in the relations');
    expect(problems).toContain(
      '#1, needs the first rule: a needs line names R<n> or ✧#<issue> R<n>',
    );
  });

  test('overturning a Dogma page is out', () => {
    const bad: Theory = {
      ...theory,
      rules: [
        {
          ...theory.rules![0],
          sources: [{ word: 'overturns', source: 'Weakening of force (Dogma)' }],
        },
        theory.rules![1],
      ],
    };
    expect(validateTheory(bad)).toContain(
      'R1, overturns Weakening of force (Dogma): a theory that overturns a Dogma page is out',
    );
  });

  test('a candidate answer carries a bill, and a map rule some reading needs', () => {
    const bad: QuestionMap = {
      ...map,
      readings: [{ ...map.readings![0], sources: [], costs: '' }, map.readings![1]],
    };
    const problems = validateTheory(bad);
    expect(problems).toContain('A1: a candidate answer carries its bill in source lines');
    expect(problems).toContain('A1 costs in play: missing');
    expect(problems).toContain('R1: no reading needs it; cut it or make it an Open');
  });

  test('the verdict must fit the kind and the objections', () => {
    expect(validateTheory({ ...map, verdict: 'passed' })).toContain(
      'verdict: a question map is "reduced to a question"',
    );
    expect(validateTheory({ ...theory, verdict: 'passed' })).toContain(
      'verdict: open objections stand, so the verdict is "passed with open objections"',
    );
    expect(validateTheory({ ...theory, objections: [], verdict: 'passed' })).toContain(
      'weaknesses: at least three when no open objection stands',
    );
  });

  test('an objection must be against a piece of the theory', () => {
    const bad: QuestionMap = { ...map, objections: [{ ...map.objections![0], against: 'A7' }] };
    expect(validateTheory(bad)).toContain(
      'objection "A2 answers #170 for less": against A7, which is not a piece of this theory',
    );
  });

  test('names do not end with a full stop, and the title has no mark', () => {
    const bad: QuestionMap = {
      ...map,
      title: '✧ The fallen cap',
      readings: [{ ...map.readings![0], name: 'At once.' }, map.readings![1]],
    };
    const problems = validateTheory(bad);
    expect(problems).toContain('title: starts with ✧; the format adds it');
    expect(problems).toContain('A1: ends with a full stop; the format adds one');
  });

  test('one-line fields, em dashes, judges and rulings', () => {
    const bad: Theory = {
      ...theory,
      play: 'A moment — with a dash.',
      opens: ['❓ Already marked.', 'Two\nlines.'],
      rulings: [{ words: 'X.', reading: ['a', 'b', 'c'] }],
      judging: { scores: [{ evidence: 6, reach: 3, parsimony: 3, play: 3, theme: 3 }], notes: 'n' },
    };
    const problems = validateTheory(bad);
    expect(problems).toContain('text: an em dash; British English here has none');
    expect(problems).toContain('open "❓ Already marked.": starts with a mark; the format adds ❓');
    expect(problems).toContain('open: one line only');
    expect(problems).toContain(`ruling "X.": Claude's reading is at most two lines`);
    expect(problems).toContain('judge 1: evidence is not 1 to 5');
    expect(validateTheory({ ...theory, hunch: 'Mine.' })).toContain(
      'judging: a hunch run has no judges',
    );
  });

  test('wiki links must name a page', () => {
    const slugs = new Set(['attention']);
    expect(validateTheory(theory, { slugs })).toEqual(['link: no wiki page "held-and-manifest"']);
  });

  test('defence counts must add up', () => {
    const bad: Theory = {
      ...theory,
      defence: {
        ...defence,
        rounds: [{ reported: 1, standing: 2, patched: 2, conceded: 1, rebutted: 0, attacks: [] }],
      },
    };
    const problems = validateTheory(bad);
    expect(problems).toContain('defence round 1: more standing than reported');
    expect(problems).toContain('defence round 1: more answered than standing');
  });
});

describe('reading a body that departs from the format', () => {
  test('names each line it cannot place', () => {
    const { body } = renderTheory(map);
    const broken = body
      .replace('- **H2.**', '- **H3.**')
      .replace('**A1. The surplus', '**A. The surplus')
      .replace(LEGEND, 'a legend');
    const { problems } = parseTheory({ title: 'The fallen cap', body: broken });
    expect(problems).toContain('title does not start with "✧ "');
    expect(problems).toContain('no legend line after the first line');
    expect(problems).toContain('H3 is out of order; expected H2');
    expect(
      problems.some((p) => p.startsWith('Candidate answers: not "[ ] **A<n>. <name>.**')),
    ).toBe(true);
  });

  test('an unknown section and a missing Defence', () => {
    const { body } = renderTheory(theory);
    const broken = body
      .replace('## Weaknesses', '## Risks')
      .replace(/<details>[\s\S]*<\/details>\n\n/, '');
    const { problems } = parseTheory({ title: '✧ X', body: broken });
    expect(problems).toContain('unknown section "## Risks"');
    expect(problems).toContain('no Defence section');
  });

  test('issue #189, the first posted map, as published', () => {
    // #189 predates this module; docs/theories.md lists how it departs from the format.
    const body = readFileSync(new URL('./fixtures/issue-189.md', import.meta.url), 'utf8');
    const { doc, problems } = parseTheory({ title: '✧ The fallen cap', body });
    const starts = (prefix: string) => problems.filter((p) => p.startsWith(prefix)).length;
    expect(doc?.kind).toBe('map');
    expect(doc?.verdict).toBe('reduced to a question');
    expect(starts("first line: not the format's first line")).toBe(1);
    expect(problems).toContain('unknown section "## What is settled"');
    expect(problems).toContain('unknown section "## Open objection"');
    expect(problems).toContain('Judging: text before the score table');
    expect(starts('Defence: not part of the format: "Examiners:')).toBe(1);
    expect(starts('Opens: does not start with ❓: "Look-alikes')).toBe(1);
    expect(starts('Candidate answers: not "[ ] **A<n>. <name>.**')).toBe(2);
    expect(starts('Candidate answers: not a bullet of the format: "- ')).toBe(10);
    expect(validateTheory(doc!)).toEqual([
      'maps question: missing',
      'held: a question map says what held',
      'readings: a question map has at least two candidate answers',
      'judgement: more than 120 words',
    ]);
  });
});
