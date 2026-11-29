import { describe, expect, test } from 'bun:test';
import { useTranslations } from '../i18n/ui';
import { type Question, questionGraph } from '../lib/questions';
import { isFinished } from '../lib/questions/constellations';
import { chartQuestions, quietSettled, ungroupedStars } from './chart';
import { glyphSvg } from './glyph';
import { layoutSkies } from './sky';
import { backdropSvg, defsSvg, mapLayersSvg, starsSvg } from './sky-svg';
import { classes, el, esc } from './svg';

function question(number: number, fixture: Partial<Question> = {}): Question {
  return {
    number,
    url: `https://github.com/TAGC/oneiros/issues/${number}`,
    kind: 'open',
    area: number % 2 ? 'Memory' : 'Beliefs',
    state: 'open',
    status: 'open',
    title: { en: `Question ${number} <with "markup">`, zh: `第 ${number} 个问题` },
    text: { en: 'English.' },
    properties: {},
    blockedBy: [],
    underminedBy: [],
    ...fixture,
  };
}

/** Six questions: a blocker and the two it blocks, a conflict, a settled blocker and a loner. */
function questions(): Question[] {
  return [
    question(1),
    question(2, { blockedBy: [1] }),
    question(3, { blockedBy: [1] }),
    question(4, { kind: 'conflict' }),
    question(5, { state: 'closed', status: 'decided' }),
    question(6, { blockedBy: [5] }),
  ];
}

function constellations(qs: Question[]) {
  const open = [
    {
      number: 40,
      url: 'https://github.com/TAGC/oneiros/milestone/40',
      state: 'open' as const,
      name: { en: 'A & B' },
      reasoning: {},
      size: 'small' as const,
      energy: 'low' as const,
      questions: qs.filter((q) => [1, 2, 3].includes(q.number)),
    },
  ];
  return {
    all: () => open,
    get: (n: number) => open.find((c) => c.number === n),
    open: () => open.filter((c) => !isFinished(c)),
    of: () => undefined,
    finished: () => open.filter(isFinished),
    toClose: () => [],
    ungrouped: () => qs.filter((q) => ![1, 2, 3].includes(q.number) && q.status === 'open'),
  };
}

function sky() {
  const qs = questions();
  const chart = chartQuestions(qs, questionGraph(qs), 'en', constellations(qs));
  const skies = layoutSkies(chart);
  const t = useTranslations('en');
  const map = { chart, t, quiet: new Set(quietSettled(chart)) };
  return { chart, skies, map, ungrouped: new Set(ungroupedStars(chart)) };
}

describe('svg strings', () => {
  test('escape text and attribute values', () => {
    expect(esc(`<a href="x">&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    expect(el('text', { x: 1, title: 'a "b"' }, esc('1 < 2'))).toBe(
      '<text x="1" title="a &quot;b&quot;">1 &lt; 2</text>',
    );
  });

  test('leave out empty attributes and close empty elements', () => {
    expect(el('circle', { r: 0, cx: undefined, cy: null, fill: false })).toBe('<circle r="0"/>');
    expect(classes('a', false, undefined, 'b')).toBe('a b');
    expect(classes(false)).toBeUndefined();
  });
});

describe('the glyph', () => {
  test('carries its status in its shape', () => {
    expect(glyphSvg({ status: 'frontier' })).toContain('class="al-open"');
    expect(glyphSvg({ status: 'blocked' })).toContain('class="al-ring"');
    expect(glyphSvg({ status: 'decided' })).toContain('class="al-disc"');
    expect(glyphSvg({ status: 'undermined' })).toContain('class="al-broken"');
    expect(glyphSvg({ status: 'ruled-out' })).toContain('class="al-slash"');
  });

  test('turns a conflict and twinkles only with a number', () => {
    const still = glyphSvg({ status: 'frontier', conflict: true });
    expect(still).toContain('transform="rotate(45)"');
    expect(still).not.toContain('al-halo');
    expect(glyphSvg({ status: 'frontier', number: 7 })).toContain('--tw:');
  });

  test('marks roles and a question in no constellation', () => {
    const g = glyphSvg({ status: 'blocked', roles: ['independent', 'peripheral'], warn: true });
    expect(g).toContain('al-orbit');
    expect(g).toContain('al-moon');
    expect(g).toContain('al-warn');
  });
});

describe('the night sky drawn', () => {
  test('draws the map as before', () => {
    const { skies, map, ungrouped } = sky();
    expect(mapLayersSvg(map, skies.areas, skies.constellations, { ungrouped })).toMatchSnapshot();
  });

  test('draws the shared definitions as before', () => {
    expect(defsSvg()).toMatchSnapshot();
  });

  test('draws a glow for each area and star, and the dial, behind the map', () => {
    const { chart, skies } = sky();
    const back = backdropSvg(chart, skies.areas);
    expect(back.match(/<radialGradient /g)).toHaveLength(chart.clusters.areas.length);
    expect(back.match(/fill="url\(#al-neb-/g)).toHaveLength(
      skies.areas.stars.length * 3 + skies.areas.clusters.length,
    );
    expect(back).toContain('class="al-dial"');
    expect(back).toContain('class="al-specks"');
    expect(backdropSvg(chart, skies.areas)).toBe(back);
  });

  test('escapes question titles in labels', () => {
    const { skies, map, ungrouped } = sky();
    const stars = starsSvg(map, skies.areas, { ungrouped });
    expect(stars).not.toContain('<with');
    expect(stars).toContain('&lt;with');
  });

  test('draws bare stars with no links, labels or hit areas', () => {
    const { skies, map, ungrouped } = sky();
    const bare = starsSvg(map, skies.areas, { ungrouped, bare: true });
    expect(bare).not.toContain('<a ');
    expect(bare).not.toContain('al-label');
    expect(bare).not.toContain('al-hit');
    expect(bare.match(/class="al-glyph/g)).toHaveLength(skies.areas.stars.length);
  });
});
