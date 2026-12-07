import { describe, expect, it } from 'vitest';

import { productSimilarityScore, tokenizeTitle } from './similarity.ts';

describe('tokenizeTitle', () => {
  it('lowercases and splits on punctuation and whitespace', () => {
    expect(tokenizeTitle('  Red Dog-Collar, Large!  ')).toEqual(['red', 'dog', 'collar', 'large']);
  });

  it('drops empty tokens', () => {
    expect(tokenizeTitle('---')).toEqual([]);
  });
});

describe('productSimilarityScore', () => {
  it('returns 1 for identical titles', () => {
    expect(productSimilarityScore(['leather dog collar', 'leather dog collar'])).toBe(1);
  });

  it('returns 0 for disjoint titles', () => {
    expect(productSimilarityScore(['leather dog collar', 'ceramic plant pot'])).toBe(0);
  });

  it('computes the Jaccard score for a pair', () => {
    expect(productSimilarityScore(['leather dog collar', 'leather cat collar'])).toBeCloseTo(
      0.5,
      10,
    );
  });

  it('averages Jaccard scores over every pair', () => {
    const score = productSimilarityScore(['red dog collar', 'red cat collar', 'blue dog collar']);

    // 0.5 (pair 1), 0.5 (pair 2), 0.2 (pair 3)
    expect(score).toBeCloseTo(0.4, 10);
  });

  it('is order independent', () => {
    const titles = ['red dog collar', 'red cat collar', 'blue dog collar'];

    expect(productSimilarityScore(titles)).toBeCloseTo(
      productSimilarityScore([...titles].reverse()),
      10,
    );
  });

  it('returns 0 for empty and single-element inputs without NaN', () => {
    expect(productSimilarityScore([])).toBe(0);
    expect(productSimilarityScore(['leather dog collar'])).toBe(0);
    expect(Number.isNaN(productSimilarityScore([]))).toBe(false);
  });

  it('returns 0 when titles only contain punctuation', () => {
    expect(productSimilarityScore(['---', '!!!'])).toBe(0);
  });

  it('ignores case and punctuation differences', () => {
    expect(productSimilarityScore(['RED, dog collar!', 'red dog collar'])).toBe(1);
  });

  it('collapses unsegmented scripts to one token (documented CJK limitation)', () => {
    // Chinese text has no whitespace, so each title becomes a single token.
    expect(productSimilarityScore(['狗狗项圈', '猫咪项圈'])).toBe(0);
    expect(productSimilarityScore(['狗狗项圈', '狗狗项圈'])).toBe(1);
  });
});
