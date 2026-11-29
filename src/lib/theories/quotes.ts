/**
 * Quotes in a theory's source lines, checked against what they cite. A source line names a page
 * with its status ("Outburst (Tenet)") or a closed issue ("closed #53"); every fragment in double
 * quotes on it must appear in that page or issue word for word. Markdown and wiki links are read
 * as the text they show, case and spacing are ignored, and "…" may stand for left-out words.
 */

/** A wiki page as a quote is checked against it. */
export interface QuotedPage {
  status?: string;
  /** Everything a reader sees on the page: title, summary, body, infobox and its tables. */
  text: string;
}

/** Where cited text comes from; `undefined` when there is no such page or issue. */
export interface QuoteSources {
  /** A page by title or alias, any case. */
  page(name: string): QuotedPage | undefined;
  /** An issue's title, body and every comment. */
  issue(number: number): string | undefined;
}

const PAGE_SOURCE = /^(.+) \(([A-Za-z]+)\)$/;
const ISSUE_SOURCE = /^closed #(\d+)(?: \([A-Za-z]+\))?$/;

/** The fragments a text puts in double quotes, straight or curly. */
export function quotesIn(text: string): string[] {
  return [...text.matchAll(/"([^"]+)"|“([^”]+)”/g)].map((m) => m[1] ?? m[2]!);
}

/** Markdown as the words a reader sees, lower case, on one line, with plain quote marks. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[!ISSUE \d+\]|\[![A-Z]+\]/g, ' ')
    .replace(/^\s*(?:>\s*)+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/^#+\s+/gm, '')
    .replace(/(\*\*|__|\*|`|~~)/g, '')
    .replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1$2')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Whether `quote` appears in `text`; each part between "…" in order. */
export function quoteIn(quote: string, text: string): boolean {
  const haystack = plainText(text);
  let from = 0;
  for (const part of quote.split(/…|\.\.\./)) {
    const needle = plainText(part);
    if (!needle) continue;
    const at = haystack.indexOf(needle, from);
    if (at < 0) return false;
    from = at + needle.length;
  }
  return true;
}

/**
 * What is wrong with one source line's citation: a page that does not exist or has another
 * status, an issue that cannot be read, or a quote its source does not contain.
 */
export function citationProblems(source: string, text: string, sources: QuoteSources): string[] {
  const issue = ISSUE_SOURCE.exec(source);
  const page = issue ? undefined : PAGE_SOURCE.exec(source);
  let cited: string | undefined;
  const problems: string[] = [];
  if (issue) {
    cited = sources.issue(Number(issue[1]));
    if (cited === undefined) return [`#${issue[1]} could not be read to check its quotes`];
  } else if (page) {
    const found = sources.page(page[1]!);
    if (!found) return [`there is no page "${page[1]}"`];
    if (found.status !== page[2])
      problems.push(
        `${page[1]} is ${found.status ? `a ${found.status}` : 'without a status'}, not a ${page[2]}`,
      );
    cited = found.text;
  } else return [];
  for (const q of quotesIn(text)) {
    if (!quoteIn(q, cited)) problems.push(`"${q}" is not in ${source}, word for word`);
  }
  return problems;
}
