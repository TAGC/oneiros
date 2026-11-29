/**
 * The repo's line-by-line text rules: dashes in English, edit history and superseded Chinese
 * terms. `bun run check` applies them to the pages and sheet data, and the question publisher
 * to a question's text, so both read the rules from here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locale } from '../i18n/locale';

/** One rule's match in a line: where it starts (0-based) and what it matched. */
export interface Hit {
  index: number;
  match: string;
}

const DASH = /—|(?<=^|\s)–(?=\s|$)/g;

/** Em dashes, and spaced en dashes used as dashes, which English text never uses. */
export function dashHits(line: string): (Hit & { what: string })[] {
  return [...line.matchAll(DASH)].map((m) => ({
    index: m.index ?? 0,
    match: m[0],
    what: m[0] === '—' ? 'em dash' : 'spaced en dash used as a dash',
  }));
}

/**
 * Phrases that report an edit to the wiki's own text instead of stating the design. Each names
 * a piece of text (row, word, phrase), so game mechanics such as "the bead is removed" pass.
 */
const TEXT_PIECE = '(?:row|column|line|word|phrase|clause|sentence|note|entry|name)s?';
const EDIT_HISTORY: Record<Locale, RegExp> = {
  en: new RegExp(
    `\\b${TEXT_PIECE}\\b[^.;:]{0,40}?\\b(?:is|are|was|were|has been|have been)(?: now)? (?:dropped|removed|deleted|cut)(?![-\\w])`,
    'gi',
  ),
  zh: /(?:行|列|词|句|条目|名称)[^。；：]{0,8}已(?:删去|删除|移除|去掉|删掉)/g,
};

/** Phrases in a line that report an edit to the text, in that line's locale. */
export function editHistoryHits(line: string, locale: Locale): Hit[] {
  return [...line.matchAll(EDIT_HISTORY[locale])].map((m) => ({
    index: m.index ?? 0,
    match: m[0],
  }));
}

/** A superseded Chinese rendering, from `src/i18n/zh-forbidden.json`. */
export interface ForbiddenTerm {
  term: string;
  preferred: string;
  note?: string;
  /** Longer strings that contain the term legitimately. */
  allow?: string[];
}

/** The superseded Chinese renderings, relative to the repo root. */
export const ZH_FORBIDDEN = 'src/i18n/zh-forbidden.json';

/** Reads the superseded Chinese renderings from the repo at `root`. */
export function forbiddenTerms(root = process.cwd()): ForbiddenTerm[] {
  return (JSON.parse(readFileSync(join(root, ZH_FORBIDDEN), 'utf8')) as { terms: ForbiddenTerm[] })
    .terms;
}

/** True if the match at `at` sits inside one of the allowed longer strings. */
function allowedAt(line: string, at: number, term: string, allow: string[]): boolean {
  return allow.some((context) => {
    for (let k = context.indexOf(term); k !== -1; k = context.indexOf(term, k + 1)) {
      if (at - k >= 0 && line.startsWith(context, at - k)) return true;
    }
    return false;
  });
}

/** Every superseded Chinese term in a line, outside its allowed longer strings. */
export function forbiddenHits(
  line: string,
  terms: ForbiddenTerm[],
): (Hit & { entry: ForbiddenTerm })[] {
  const hits: (Hit & { entry: ForbiddenTerm })[] = [];
  for (const entry of terms) {
    for (let at = line.indexOf(entry.term); at !== -1; at = line.indexOf(entry.term, at + 1)) {
      if (!allowedAt(line, at, entry.term, entry.allow ?? []))
        hits.push({ index: at, match: entry.term, entry });
    }
  }
  return hits;
}
