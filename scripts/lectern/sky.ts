/**
 * The sky the Shelf draws its asterisms on: every question where the Astrolabe's night sky
 * places it, clustered by constellation when there are constellations, scaled to the page.
 * The layout is the Astrolabe's own (`src/astrolabe/sky.ts`); this only picks what the page needs.
 */
import { chartQuestions, type StarStatus } from '../../src/astrolabe/chart';
import { layoutSkies } from '../../src/astrolabe/sky';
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
}

const round = (v: number) => Math.round(v * 10) / 10;

/** The sky for these questions, laid out as the Astrolabe lays out its night sky in English. */
export function skyFrom(questions: Question[], constellations?: Constellations): PageSky {
  const chart = chartQuestions(questions, questionGraph(questions), 'en', constellations);
  if (!chart.stars.length)
    return { width: SKY_WIDTH, height: 0, by: 'areas', stars: [], constellations: [] };
  const skies = layoutSkies(chart);
  const layout = skies.constellations ?? skies.areas;
  const k = SKY_WIDTH / layout.width;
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
