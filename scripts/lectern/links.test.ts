import { describe, expect, test } from 'bun:test';
import { linkWiki, WIKI_BASE } from './links';

describe('linkWiki', () => {
  test('the hosted wiki is the base', () => {
    expect(WIKI_BASE).toBe('https://tagc.github.io/oneiros/wiki/');
  });

  test('a wiki link becomes a link to its page, with its label and section', () => {
    expect(linkWiki('capped by its maximum [[Coherence]].')).toBe(
      `capped by its maximum [Coherence](${WIKI_BASE}coherence/).`,
    );
    expect(linkWiki('see [[coherence#Maximum Coherence|the maximum]]')).toBe(
      `see [the maximum](${WIKI_BASE}coherence/#maximum-coherence)`,
    );
  });

  test('a wiki link to no page keeps its label as plain text', () => {
    expect(linkWiki('a [[No such page here]] link')).toBe('a No such page here link');
  });

  test("a page's path becomes its title, linked; line numbers and backticks go", () => {
    expect(linkWiki('"quote" (src/content/wiki/force.md)')).toBe(
      `"quote" ([Force](${WIKI_BASE}force/))`,
    );
    expect(linkWiki('Coherence, `src/content/wiki/coherence.md:34`: "A will"')).toBe(
      `Coherence, [Coherence](${WIKI_BASE}coherence/): "A will"`,
    );
  });

  test('a path to no page is left alone', () => {
    expect(linkWiki('src/content/wiki/no-such-page.md')).toBe('src/content/wiki/no-such-page.md');
  });
});
