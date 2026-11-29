/**
 * The sky the Shelf draws its asterisms on: every question where the Astrolabe's night sky
 * places it, clustered by constellation when there are constellations, scaled to the page.
 * The layout and the drawing are the Astrolabe's own (`src/astrolabe/sky.ts`, `sky-svg.ts`);
 * this only picks what the page needs.
 */
import { useTranslations } from '../../src/i18n/ui';
import {
  chartQuestions,
  quietSettled,
  STAR_STATUSES,
  type StarStatus,
  ungroupedStars,
} from '../../src/astrolabe/chart';
import { glyphSvg } from '../../src/astrolabe/glyph';
import { layoutSkies } from '../../src/astrolabe/sky';
import {
  areaNamesSvg,
  backdropSvg,
  clusterNamesSvg,
  constellationsSvg,
  defsSvg,
  starsSvg,
  threadsSvg,
} from '../../src/astrolabe/sky-svg';
import { getQuestions, type Question, questionGraph } from '../../src/lib/questions';
import { type Constellations, getConstellations } from '../../src/lib/questions/constellations';

/** The width of the page's sky; heights keep the Astrolabe's proportions. */
export const SKY_WIDTH = 1000;

export interface PageStar {
  number: number;
  x: number;
  y: number;
  title: string;
  state: 'open' | 'closed';
  status: StarStatus;
  conflict: boolean;
  /** Its open constellation, by milestone number. */
  constellation?: number;
}

export interface PageConstellation {
  number: number;
  name: string;
  /** Pairs of star numbers the Astrolabe joins. */
  segments: [number, number][];
}

export interface PageSky {
  width: number;
  height: number;
  by: 'areas' | 'constellations';
  stars: PageStar[];
  /** The open constellations; empty when clustered by area. */
  constellations: PageConstellation[];
  /**
   * The Astrolabe's night sky drawn at the page's scale, as SVG markup for the Shelf's own SVG:
   * its decoration, threads, constellation marks and bare star glyphs, styled by
   * `astrolabe.css` inside an element of class `astrolabe` with `data-cluster` set to `by`.
   */
  art: string;
  /** Each status's glyph as the Astrolabe draws it, centred on the origin, for the Shelf's key. */
  glyphs: Record<StarStatus, string>;
}

const GLYPHS = Object.fromEntries(
  STAR_STATUSES.map((status) => [status, glyphSvg({ status })]),
) as Record<StarStatus, string>;

const round = (v: number) => Math.round(v * 10) / 10;

/** The sky for these questions, laid out as the Astrolabe lays out its night sky in English. */
export function skyFrom(questions: Question[], constellations?: Constellations): PageSky {
  const chart = chartQuestions(questions, questionGraph(questions), 'en', constellations);
  if (!chart.stars.length)
    return {
      width: SKY_WIDTH,
      height: 0,
      by: 'areas',
      stars: [],
      constellations: [],
      art: '',
      glyphs: GLYPHS,
    };
  const skies = layoutSkies(chart);
  const layout = skies.constellations ?? skies.areas;
  const k = SKY_WIDTH / layout.width;
  const map = { chart, t: useTranslations('en'), quiet: new Set(quietSettled(chart)) };
  // What the Astrolabe shows in this clustering, with the stars bare: the Shelf names its own.
  const marks = skies.constellations
    ? clusterNamesSvg(map, layout) + constellationsSvg(map, layout)
    : areaNamesSvg(map, layout);
  const art =
    defsSvg() +
    `<g transform="scale(${Number(k.toFixed(6))})">` +
    backdropSvg(chart, layout) +
    threadsSvg(map, layout) +
    marks +
    starsSvg(map, layout, { ungrouped: new Set(ungroupedStars(chart)), bare: true }) +
    '</g>';
  const byNumber = new Map(chart.stars.map((s) => [s.number, s]));
  const names = new Map(chart.constellations.map((c) => [c.number, c]));
  return {
    width: SKY_WIDTH,
    height: Math.ceil(layout.height * k),
    by: layout.by,
    stars: layout.stars.map((p) => {
      const s = byNumber.get(p.number)!;
      return {
        number: p.number,
        x: round(p.x * k),
        y: round(p.y * k),
        title: s.label,
        state: s.question.state,
        status: s.status,
        conflict: s.question.kind === 'conflict',
        ...(s.constellation !== undefined && { constellation: s.constellation }),
      };
    }),
    constellations: layout.constellations
      .filter((c) => !c.finished)
      .map((c) => ({
        number: c.number,
        name: names.get(c.number)?.name ?? '',
        segments: c.segments,
      })),
    art,
    glyphs: GLYPHS,
  };
}

let last: { questions: unknown; sky: PageSky } | undefined;

/** The sky from the repo's question cache, laid out again only when the cache changes. */
export function readSky(): PageSky {
  const all = getQuestions();
  if (last?.questions !== all)
    last = { questions: all, sky: skyFrom(all.all(), getConstellations(all)) };
  return last.sky;
}
