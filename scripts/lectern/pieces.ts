/**
 * What Lectern's page needs from a theory issue, read through the theory format module: the
 * header facts, the pieces in the page's shape, and the relations the Shelf draws.
 */
import {
  type IssueText,
  type Objection,
  parseTheory,
  type SourceLine,
  type TheoryDoc,
} from '../../src/lib/theories/theory-format';

/** A source line as the page draws it: the source with its links and emphasis dropped. */
export interface PageLine {
  word: SourceLine['word'];
  ref: string;
  text: string;
}

export interface PagePiece {
  /** `H1`, `R1`, `A1`, `#182`, or a new term. */
  id: string;
  kind: 'held' | 'term' | 'rule' | 'answer' | 'reading';
  title?: string;
  says: string;
  lines: PageLine[];
  /** The ids of the pieces this one rests on. */
  needs: string[];
  note?: string;
  by?: string | null;
  play?: string;
  bill?: string;
  /** The open objections against this piece. */
  objections?: PageObjection[];
}

export interface PageObjection {
  who: string;
  text: string;
  answer: string;
  /** Kept only on an objection against a piece the body lacks. */
  against?: string;
}

export interface PageHeader {
  map: boolean;
  /** The question a map maps, as `#170`. */
  maps: string | null;
  verdict: string;
}

export interface PageLink {
  to: number;
  kind: 'rival' | 'builds' | 'supersedes';
}

export interface PageIssue {
  head: PageHeader;
  pieces: PagePiece[];
  /** The open objections drawn on no piece: against the whole theory, or a piece it lacks. */
  objections: PageObjection[];
  links: PageLink[];
  /** The questions it claims, by issue number: a theory's answers, or the one a map maps. */
  claims: number[];
  /** Where the body departs from the format. */
  problems: string[];
}

const plain = (t: string) =>
  t
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|\*/g, '')
    .trim();
const idsIn = (t: string) => [...t.matchAll(/\b([HR]\d+)\b/g)].map((m) => m[1]);
/** The "(H1)" a claim cites its pieces by. */
const citesIn = (t: string) => [...t.matchAll(/\(([HR]\d+)\)/g)].map((m) => m[1]);
const unique = (ids: string[]) => [...new Set(ids)];
/** The "(H1)" a claim cites its pieces by, dropped from what it says. */
const uncite = (t: string) => plain(t).replace(/\s*\([HR]\d+\)/g, '');

const line = (s: SourceLine): PageLine => ({
  word: s.word,
  ref: plain(s.source),
  text: plain(s.text ?? ''),
});

/**
 * A piece rests on the pieces its own text cites, "(H1)", and on its *needs* lines. A quote in a
 * source line is a page's words, not the theory's, so an id there is no need.
 */
function needsOf(id: string, text: string, lines: PageLine[]): string[] {
  const needed = lines.filter((l) => l.word === 'needs').flatMap((l) => idsIn(l.ref));
  return unique([...citesIn(text), ...needed]).filter((x) => x !== id);
}

const LINK_KIND = { rivals: 'rival', buildsOn: 'builds', supersedes: 'supersedes' } as const;

function pieces(doc: TheoryDoc): PagePiece[] {
  const out: PagePiece[] = [];
  if (doc.kind === 'map') {
    (doc.held ?? []).forEach((h, i) => {
      const id = `H${i + 1}`;
      const lines = h.sources.map(line);
      out.push({
        id,
        kind: 'held',
        says: uncite(h.claim),
        lines,
        needs: needsOf(id, h.claim, lines),
        ...(h.play && { play: plain(h.play) }),
      });
    });
  }
  for (const t of doc.terms ?? []) {
    out.push({
      id: t.term,
      kind: 'term',
      title: t.term,
      says: plain(t.definition),
      lines: [],
      needs: needsOf(t.term, t.definition, []),
      ...(t.why && { note: `Why no existing term fits: ${plain(t.why)}` }),
    });
  }
  (doc.rules ?? []).forEach((r, i) => {
    const id = `R${i + 1}`;
    const lines = r.sources.map(line);
    out.push({
      id,
      kind: 'rule',
      says: uncite(r.rule),
      lines,
      needs: needsOf(id, r.rule, lines),
      ...(r.play && { play: plain(r.play) }),
    });
  });
  if (doc.kind === 'theory') {
    for (const a of doc.answers ?? []) {
      const lines = a.sources.map(line);
      out.push({
        id: `#${a.issue}`,
        kind: 'answer',
        title: plain(a.title),
        says: uncite(a.answer),
        lines,
        needs: needsOf(`#${a.issue}`, a.answer, lines),
      });
    }
  } else {
    (doc.readings ?? []).forEach((r, i) => {
      const lines = r.sources.map(line);
      const bill = [
        r.gains && `Gains: ${plain(r.gains)}`,
        r.costs && `Costs in play: ${plain(r.costs)}`,
      ]
        .filter(Boolean)
        .join(' ');
      out.push({
        id: `A${i + 1}`,
        kind: 'reading',
        title: plain(r.name),
        says: plain(r.says),
        by: r.by ? plain(r.by) : null,
        lines,
        needs: lines.filter((l) => l.word === 'needs' && /^[HR]\d+$/.test(l.ref)).map((l) => l.ref),
        ...(r.play && { play: plain(r.play) }),
        ...(bill && { bill }),
      });
    });
  }
  return out;
}

const objectionOf = (o: Objection): PageObjection => ({
  who: o.by,
  text: `${plain(o.title)}. ${plain(o.proof)}`,
  answer: `${o.answer.move}: ${plain(o.answer.text)}`.replace(/\.$/, ''),
});

/**
 * Draws each open objection on the piece it is against, and returns the rest: those against the
 * whole theory, and those against a piece the body lacks (a departure from the format).
 */
function placeObjections(doc: TheoryDoc, list: PagePiece[], problems: string[]): PageObjection[] {
  const rest: PageObjection[] = [];
  for (const o of doc.objections ?? []) {
    const target = o.against ? list.find((p) => p.id === o.against) : undefined;
    if (target) {
      target.objections = [...(target.objections ?? []), objectionOf(o)];
      continue;
    }
    if (o.against)
      problems.push(`Open objections: "${plain(o.title)}" is against ${o.against}, not a piece`);
    rest.push({ ...objectionOf(o), ...(o.against && { against: o.against }) });
  }
  return rest;
}

/** Reads a theory issue into what the page needs. */
export function readIssue(issue: IssueText): PageIssue {
  const parsed = parseTheory(issue);
  const { doc } = parsed;
  const problems = [...parsed.problems];
  if (!doc)
    return {
      head: { map: false, maps: null, verdict: 'Verdict not stated' },
      pieces: [],
      objections: [],
      links: [],
      claims: [],
      problems,
    };
  const verdict = doc.verdict
    ? doc.verdict[0].toUpperCase() + doc.verdict.slice(1)
    : 'Verdict not stated';
  const links = (Object.keys(LINK_KIND) as (keyof typeof LINK_KIND)[]).flatMap((key) =>
    (doc.relations[key] ?? []).map((to) => ({ to, kind: LINK_KIND[key] })),
  );
  const list = pieces(doc);
  const claims =
    doc.kind === 'map'
      ? doc.maps.issue
        ? [doc.maps.issue]
        : []
      : [...new Set((doc.answers ?? []).map((a) => a.issue))];
  return {
    head: {
      map: doc.kind === 'map',
      maps: doc.kind === 'map' && doc.maps.issue ? `#${doc.maps.issue}` : null,
      verdict,
    },
    pieces: list,
    objections: placeObjections(doc, list, problems),
    links,
    claims,
    problems,
  };
}

/**
 * A fixture's issue text: a theory issue body after a first-line comment that gives its title,
 * `<!-- … title: ✧ Title -->`. The comment is not part of the body.
 */
export function readFixture(text: string, name: string): IssueText {
  const comment = /^<!--([\s\S]*?)-->\n*/.exec(text);
  const title = comment && /title:\s*(.+?)\s*$/.exec(comment[1])?.[1];
  return { title: title || name, body: comment ? text.slice(comment[0].length) : text };
}
