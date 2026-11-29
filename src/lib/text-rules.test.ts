import { describe, expect, test } from 'bun:test';
import { dashHits, editHistoryHits, forbiddenHits, forbiddenTerms } from './text-rules';

describe('text rules', () => {
  test('dashHits finds em dashes and spaced en dashes, not ranges', () => {
    expect(dashHits('a — b – c 1–3').map((h) => [h.index, h.what])).toEqual([
      [2, 'em dash'],
      [6, 'spaced en dash used as a dash'],
    ]);
  });

  test('editHistoryHits finds edits to the text, not game mechanics', () => {
    expect(editHistoryHits('The Memory row is dropped.', 'en').map((h) => h.match)).toEqual([
      'row is dropped',
    ]);
    expect(editHistoryHits('The bead is removed.', 'en')).toEqual([]);
    expect(editHistoryHits('那一行已删去', 'zh').map((h) => h.match)).toEqual(['行已删去']);
  });

  test('forbiddenHits skips a term inside an allowed longer string', () => {
    const terms = forbiddenTerms();
    expect(forbiddenHits('做梦者醒来', terms)).toEqual([]);
    expect(forbiddenHits('梦者醒来', terms).map((h) => h.entry.preferred)).toEqual(['做梦者']);
  });
});
