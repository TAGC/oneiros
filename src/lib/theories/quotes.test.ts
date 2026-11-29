import { describe, expect, test } from 'bun:test';
import { citationProblems, plainText, type QuoteSources, quoteIn, quotesIn } from './quotes';

const PAGE = `An **outburst** is what happens to [[force]] above your [[mood capacity|capacity]] that
you have not spent. It is [overt](/wiki/overt/), so it flares _Attention_.

> [!ISSUE 12]
> Whether it costs Coherence is open.

| Cost | Value |
|---|---|
| Coherence | 2 |`;

const sources: QuoteSources = {
  page: (name) => (name.toLowerCase() === 'outburst' ? { status: 'Tenet', text: PAGE } : undefined),
  issue: (n) =>
    n === 53
      ? 'Notion\nThe designer said: “it is only that outside contribution that bursts out”.'
      : undefined,
};

describe('quotes', () => {
  test('are the fragments in straight or curly double quotes', () => {
    expect(quotesIn('a "one" b “two” c')).toEqual(['one', 'two']);
    expect(quotesIn('no quotes here')).toEqual([]);
  });

  test('read markdown as the words a reader sees', () => {
    expect(
      plainText('An **outburst** is [[force]] and [[mood capacity|capacity]], [overt](x).'),
    ).toBe('an outburst is force and capacity, overt.');
  });

  test('match word for word across markup, line breaks and case', () => {
    expect(quoteIn('what happens to force above your capacity that you have not spent', PAGE)).toBe(
      true,
    );
    expect(quoteIn('It is overt, so it flares Attention', PAGE)).toBe(true);
    expect(quoteIn('Whether it costs Coherence is open', PAGE)).toBe(true);
  });

  test('take "…" for left-out words, in order', () => {
    expect(quoteIn('An outburst is … not spent', PAGE)).toBe(true);
    expect(quoteIn('not spent … An outburst is', PAGE)).toBe(false);
  });

  test('fail on a single changed or added word', () => {
    expect(
      quoteIn('what happens to force above your mood capacity that you have not spent', PAGE),
    ).toBe(false);
    expect(quoteIn('what happens to all force above your capacity', PAGE)).toBe(false);
  });
});

describe('a citation', () => {
  test('passes when the page has its status and every quote', () => {
    expect(
      citationProblems(
        'Outburst (Tenet)',
        '"is what happens to force"; "flares Attention"',
        sources,
      ),
    ).toEqual([]);
    expect(citationProblems('Outburst (Tenet)', 'a restatement with no quote', sources)).toEqual(
      [],
    );
  });

  test('names each quote its source does not hold', () => {
    expect(
      citationProblems(
        'Outburst (Tenet)',
        '"is what happens to force" and "is what happens to all force"',
        sources,
      ),
    ).toEqual(['"is what happens to all force" is not in Outburst (Tenet), word for word']);
  });

  test('names a missing page or a wrong status', () => {
    expect(citationProblems('Outbursts (Tenet)', '"x"', sources)).toEqual([
      'there is no page "Outbursts"',
    ]);
    expect(citationProblems('Outburst (Dogma)', '"flares Attention"', sources)).toEqual([
      'Outburst is a Tenet, not a Dogma',
    ]);
  });

  test('checks a closed issue against its body and comments', () => {
    expect(
      citationProblems(
        'closed #53 (Notion)',
        'the designer\'s words, "it is only that outside contribution that bursts out"',
        sources,
      ),
    ).toEqual([]);
    expect(citationProblems('closed #53', '"only outside force bursts"', sources)).toEqual([
      '"only outside force bursts" is not in closed #53, word for word',
    ]);
    expect(citationProblems('closed #9', '"x"', sources)).toEqual([
      '#9 could not be read to check its quotes',
    ]);
  });
});
