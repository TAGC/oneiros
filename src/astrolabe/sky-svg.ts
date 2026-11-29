/**
 * The night sky drawn as SVG strings: the shared definitions, the decoration behind the map and
 * the map's layers. `SharedDefs.astro`, `Backdrop.astro` and `Sky.astro` render these, and
 * Lectern's Shelf draws the same sky from them (`scripts/lectern/sky.ts`), so the two never drift.
 */
import { HTML_LANG } from '../i18n/locale';
import type { UI } from '../i18n/ui';
import { THREAD_KINDS } from '../lib/questions';
import { scatterSpecks, speckPaths } from './backdrop';
import { type StarChart, starsOf } from './chart';
import { constellationFacts } from './facts';
import { glyphSvg } from './glyph';
import { mulberry32, type SkyLayout } from './sky';
import { classes, el, esc } from './svg';
import { areaKey, areaTint } from './tints';

const f = (v: number) => Number(v.toFixed(1));

/** Gradients and arrowheads both views use, in their own SVG that is never hidden. */
export function defsSvg(): string {
  const stops = (a: string, b: string) =>
    el('stop', { offset: '0', class: a }) + el('stop', { offset: '1', class: b });
  return el(
    'svg',
    { class: 'al-defs', width: '0', height: '0', 'aria-hidden': 'true', focusable: 'false' },
    el(
      'defs',
      {},
      el('radialGradient', { id: 'al-halo' }, stops('al-halo-0', 'al-halo-1')),
      el('radialGradient', { id: 'al-halo-conflict' }, stops('al-halo-c0', 'al-halo-c1')),
      ...THREAD_KINDS.map((kind) =>
        el(
          'marker',
          {
            id: `al-arrow-${kind}`,
            viewBox: '0 0 8 8',
            refX: '7',
            refY: '4',
            markerWidth: '8',
            markerHeight: '8',
            markerUnits: 'userSpaceOnUse',
            orient: 'auto',
          },
          el('path', { class: `al-arrow-${kind}`, d: 'M0,0.6L8,4L0,7.4L2.2,4Z' }),
        ),
      ),
    ),
  );
}

/**
 * The night sky's decoration, drawn as code: background specks, a faint engraved dial and a soft
 * glow per area. The designer ruled the Astrolabe interface decoration, so it may be drawn as
 * code. The glows follow `layout`; the specks and dial only its size.
 */
export function backdropSvg(chart: StarChart, layout: SkyLayout): string {
  const W = layout.width;
  const H = layout.height;
  /** The client lets the sky zoom out to about 1.6 times the fitted view. */
  const pad = Math.max(W, H) * 0.35;
  const cx = f(W / 2);
  const cy = f(H / 2);
  const R = Math.max(W, H) * 0.58;

  const gradients = chart.clusters.areas.map((g) =>
    el(
      'radialGradient',
      { id: `al-neb-${areaKey(g.area)}`, style: `--tint:${areaTint(g.area)}` },
      el('stop', { offset: '0', class: 'al-neb-0' }),
      el('stop', { offset: '0.5', class: 'al-neb-1' }),
      el('stop', { offset: '1', class: 'al-neb-2' }),
    ),
  );
  const specks = speckPaths(scatterSpecks(W, H, pad)).map((p) =>
    el('path', {
      d: p.d,
      'fill-opacity': p.opacity,
      class: p.tw ? 'al-tw' : undefined,
      style: p.tw ? `--tw:${p.tw.period}s;--tw-delay:-${p.tw.delay}s` : undefined,
    }),
  );

  const rings = [1, 2, 3, 4, 5].map((i) =>
    el('circle', {
      cx,
      cy,
      r: f((R * i) / 5),
      'stroke-width': i === 5 ? 1.2 : 0.7,
      'stroke-dasharray': i === 5 ? undefined : '2 6',
    }),
  );
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = (i * 5 * Math.PI) / 180;
    const inner = i % 3 === 0 ? R : R + 7;
    return el('line', {
      x1: f(W / 2 + Math.cos(a) * inner),
      y1: f(H / 2 + Math.sin(a) * inner),
      x2: f(W / 2 + Math.cos(a) * (R + 14)),
      y2: f(H / 2 + Math.sin(a) * (R + 14)),
      'stroke-width': '0.7',
    });
  });
  const spokes = Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30 * Math.PI) / 180;
    return (
      el('line', {
        x1: f(W / 2 + Math.cos(a) * R * 0.2),
        y1: f(H / 2 + Math.sin(a) * R * 0.2),
        x2: f(W / 2 + Math.cos(a) * R),
        y2: f(H / 2 + Math.sin(a) * R),
        'stroke-width': '0.6',
        'stroke-dasharray': '1 7',
      }) +
      el(
        'text',
        {
          x: f(W / 2 + Math.cos(a) * (R + 32)),
          y: f(H / 2 + Math.sin(a) * (R + 32) + 4),
          'text-anchor': 'middle',
        },
        `${i * 30}°`,
      )
    );
  });
  const ellipse = el('ellipse', {
    cx,
    cy,
    rx: f(R * 0.78),
    ry: f(R * 0.5),
    transform: `rotate(-18 ${cx} ${cy})`,
    'stroke-width': '0.8',
    'stroke-dasharray': '6 5',
  });

  const areaOf = new Map(chart.stars.map((s) => [s.number, s.question.area]));
  const glowRandom = mulberry32(11);
  const wisps = layout.stars.flatMap((s) => {
    const key = areaKey(areaOf.get(s.number));
    const main = el('circle', {
      cx: s.x,
      cy: s.y,
      r: f(78 + glowRandom() * 26),
      fill: `url(#al-neb-${key})`,
    });
    const extra = [0, 1].map(() => {
      const angle = glowRandom() * Math.PI * 2;
      const dist = 24 + glowRandom() * 34;
      return el('circle', {
        cx: f(s.x + Math.cos(angle) * dist),
        cy: f(s.y + Math.sin(angle) * dist),
        r: f(40 + glowRandom() * 40),
        fill: `url(#al-neb-${key})`,
        opacity: 0.7,
      });
    });
    return [main, ...extra];
  });
  const glows = layout.clusters.map((a) =>
    el('ellipse', {
      cx: a.x,
      cy: a.y,
      rx: f(a.rx + 30),
      ry: f(a.ry + 20),
      fill: `url(#al-neb-${areaKey(a.area)})`,
      opacity: '0.8',
    }),
  );

  return (
    el('defs', {}, ...gradients) +
    el('g', { class: 'al-specks', 'aria-hidden': 'true' }, ...specks) +
    el(
      'g',
      { class: 'al-dial', 'aria-hidden': 'true' },
      ...rings,
      el('circle', { cx, cy, r: f(R + 14), 'stroke-width': '0.7' }),
      ...ticks,
      ...spokes,
      ellipse,
    ) +
    el('g', { class: 'al-nebulae', 'aria-hidden': 'true' }, ...wisps, ...glows)
  );
}

/** What the map's layers share. */
export interface SkyMap {
  chart: StarChart;
  t: UI;
  /** Settled questions with no thread to an open one; they hide unless "Show settled" is on. */
  quiet: ReadonlySet<number>;
}

const areaName = (t: UI, area: string | undefined) =>
  area ? (t.areaNames[area] ?? area) : t.noArea;

/** Each area's name over its cluster. */
export function areaNamesSvg({ t }: SkyMap, layout: SkyLayout): string {
  return el(
    'g',
    { class: 'al-area-names', 'aria-hidden': 'true' },
    ...layout.clusters.map((area) =>
      area.label
        ? el(
            'text',
            {
              x: area.label.x,
              y: area.label.y,
              'text-anchor': 'middle',
              style: `--tint:${areaTint(area.area)}`,
            },
            esc(areaName(t, area.area)),
          )
        : '',
    ),
  );
}

/** The threads between stars, each with its kind's arrowhead. */
export function threadsSvg({ quiet }: SkyMap, layout: SkyLayout): string {
  return el(
    'g',
    { class: 'al-threads', 'aria-hidden': 'true' },
    ...layout.threads.map((thread) =>
      el('path', {
        class: classes(
          'al-thread',
          `al-thread-${thread.kind}`,
          (quiet.has(thread.from) || quiet.has(thread.to)) && 'al-quiet',
        ),
        'data-from': thread.from,
        'data-to': thread.to,
        'data-kind': thread.kind,
        d: thread.d,
        'marker-end': `url(#al-arrow-${thread.kind})`,
      }),
    ),
  );
}

/** The name of the cluster of questions in no constellation. */
export function clusterNamesSvg({ t }: SkyMap, byConstellation: SkyLayout): string {
  return el(
    'g',
    { class: 'al-cluster-names', 'aria-hidden': 'true' },
    ...byConstellation.clusters.map((cluster) =>
      cluster.label
        ? el(
            'text',
            { x: cluster.label.x, y: cluster.label.y, 'text-anchor': 'middle' },
            esc(t.astrolabe.noConstellation),
          )
        : '',
    ),
  );
}

/** Each constellation's lines, rings and name, where the layout by constellation puts its stars. */
export function constellationsSvg({ chart, t, quiet }: SkyMap, byConstellation: SkyLayout): string {
  const groupOf = new Map(chart.constellations.map((c) => [c.number, c]));
  const at = new Map(byConstellation.stars.map((s) => [s.number, s]));
  return el(
    'g',
    { class: 'al-constellations', 'aria-hidden': 'true' },
    ...byConstellation.constellations.map((placed) => {
      const c = groupOf.get(placed.number)!;
      // A finished constellation is faint, has no facts line and ignores the filter.
      const allQuiet = starsOf(c).every((n) => quiet.has(n));
      const lines = placed.segments.map(([from, to]) => {
        const p = at.get(from)!;
        const q = at.get(to)!;
        return el('line', {
          class: classes('al-cline', (quiet.has(from) || quiet.has(to)) && 'al-quiet'),
          'data-a': from,
          'data-b': to,
          x1: p.x,
          y1: p.y,
          x2: q.x,
          y2: q.y,
        });
      });
      const rings = starsOf(c).map((n) => {
        const p = at.get(n)!;
        return el('circle', {
          class: classes('al-cring', quiet.has(n) && 'al-quiet'),
          'data-n': n,
          cx: p.x,
          cy: p.y,
          r: p.r + 6,
        });
      });
      const name = el(
        'text',
        {
          class: 'al-cname',
          x: placed.label.x,
          y: placed.label.y + 15,
          'text-anchor': 'middle',
          lang: HTML_LANG[c.nameLang],
        },
        esc(c.name),
      );
      const meta = placed.finished
        ? ''
        : el(
            'text',
            {
              class: 'al-cmeta',
              x: placed.label.x,
              y: placed.label.y + 31,
              'text-anchor': 'middle',
            },
            esc(constellationFacts(c, t)),
          );
      return el(
        'g',
        {
          class: classes('al-cgroup', placed.finished && 'al-cfinished', allQuiet && 'al-quiet'),
          'data-c': c.number,
          'data-size': placed.finished ? undefined : c.size,
          'data-energy': placed.finished ? undefined : c.energy,
        },
        ...lines,
        ...rings,
        name,
        meta,
      );
    }),
  );
}

export interface StarsOptions {
  /** Open questions in no constellation, which carry a warning mark. */
  ungrouped: ReadonlySet<number>;
  /**
   * Glyphs only: no link to the star's panel, no label and no hit area, for a page that draws
   * the sky as a backdrop (Lectern's Shelf). Off for the Astrolabe.
   */
  bare?: boolean;
}

/** Every star: its glyph, and unless bare, its link to its panel and its label. */
export function starsSvg(
  { chart, t, quiet }: SkyMap,
  layout: SkyLayout,
  options: StarsOptions,
): string {
  const a = t.astrolabe;
  const byNumber = new Map(chart.stars.map((s) => [s.number, s]));
  return el(
    'g',
    { class: 'al-stars' },
    ...layout.stars.map((placed) => {
      const star = byNumber.get(placed.number)!;
      const q = star.question;
      const conflict = q.kind === 'conflict';
      const glyph = glyphSvg({
        status: star.status,
        conflict,
        roles: star.roles,
        number: star.number,
        warn: options.ungrouped.has(star.number),
      });
      const cls = classes(
        'al-star',
        `al-st-${star.status}`,
        q.status === 'open' ? 'al-is-open' : 'al-is-closed',
        star.roles.includes('central') && 'al-central',
        quiet.has(star.number) && 'al-quiet',
      );
      const data = {
        'data-n': star.number,
        'data-c': star.constellation,
        'data-area': areaKey(q.area),
      };
      if (options.bare)
        return el(
          'g',
          { class: cls, ...data },
          el('g', { transform: `translate(${placed.x} ${placed.y})` }, glyph),
        );
      const status = conflict ? a.withConflict(a.status[star.status]) : a.status[star.status];
      const { label } = placed;
      const lines = label.lines.map((line, i) =>
        el(
          'tspan',
          { x: label.x, y: Number((label.y + label.size - 1 + i * label.lineHeight).toFixed(1)) },
          esc(line),
        ),
      );
      return el(
        'a',
        {
          href: `#star-${star.number}`,
          class: cls,
          ...data,
          'aria-label': a.starLabel(star.number, star.label, status, areaName(t, q.area)),
        },
        el(
          'g',
          { transform: `translate(${placed.x} ${placed.y})` },
          el('circle', { class: 'al-hit', r: '16' }),
          el('circle', { class: 'al-focus', r: placed.r + 8 }),
          glyph,
        ),
        el(
          'text',
          {
            class: 'al-label',
            'text-anchor': label.anchor,
            lang: HTML_LANG[star.labelLang],
            style: `font-size:${label.size}px`,
          },
          ...lines,
        ),
      );
    }),
  );
}

/**
 * The map over the decoration, clustered by area, with the constellation marks drawn where the
 * layout by constellation puts them (they show only when clustered by constellation).
 */
export function mapLayersSvg(
  map: SkyMap,
  layout: SkyLayout,
  byConstellation: SkyLayout | undefined,
  stars: StarsOptions,
): string {
  return (
    areaNamesSvg(map, layout) +
    threadsSvg(map, layout) +
    (byConstellation
      ? clusterNamesSvg(map, byConstellation) + constellationsSvg(map, byConstellation)
      : '') +
    starsSvg(map, layout, stars)
  );
}
