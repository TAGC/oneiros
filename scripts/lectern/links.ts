// Links in Claude's replies: wiki links and wiki page paths become Markdown links to the hosted
// wiki, resolved with the wiki's own resolver, so the page renders only links it can trust.
import GithubSlugger from 'github-slugger';
import { SITE, wikiUrl } from '../../src/lib/site';
import { allSources, parseWikiLink, resolve, WIKI_LINK } from '../../src/lib/wiki';

/** The hosted wiki's origin and base: every link the page renders starts with it. */
export const WIKI_BASE = `${SITE}${wikiUrl('x').replace(/x\/$/, '')}`;

const href = (slug: string, section?: string) =>
  SITE + wikiUrl(slug, section ? new GithubSlugger().slug(section) : undefined);

// A wiki page's path, as Claude cites its file, with an optional line number and backticks.
const PAGE_PATH = /`?src\/content\/wiki\/([a-z0-9-]+)\.mdx?(?::\d+(?:-\d+)?)?`?/g;

/** One reply line with `[[Target#Section|label]]` and wiki page paths turned into Markdown links. */
export function linkWiki(line: string): string {
  return line
    .replace(WIKI_LINK, (_, inner: string) => {
      const link = parseWikiLink(inner);
      if (!link.target) return link.label;
      const found = resolve(link.target);
      return found.exists ? `[${link.label}](${href(found.slug, link.section)})` : link.label;
    })
    .replace(PAGE_PATH, (whole, slug: string) => {
      const page = allSources().find((s) => s.slug === slug);
      return page ? `[${page.title}](${href(page.slug)})` : whole;
    });
}
