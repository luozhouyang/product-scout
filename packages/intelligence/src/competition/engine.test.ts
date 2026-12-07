import { describe, expect, it } from 'vitest';

import { analyzeCompetition, type CompetitionInput } from './engine.ts';

function input(overrides: Partial<CompetitionInput> = {}): CompetitionInput {
  return {
    nicheId: 'niche-1',
    listings: [],
    reviews: [],
    evidenceIds: [],
    ...overrides,
  };
}

describe('analyzeCompetition', () => {
  it('handles an empty niche without NaN', () => {
    const result = analyzeCompetition(input({ evidenceIds: ['ev-1'] }));

    expect(result.nicheId).toBe('niche-1');
    expect(result.listingCount).toBe(0);
    expect(result.sellerCount).toBe(0);
    expect(result.priceDistribution.values).toEqual([]);
    expect(result.priceDistribution.median).toBeUndefined();
    expect(result.topProducts).toEqual([]);
    expect(result.topSellers).toEqual([]);
    expect(result.concentration).toBeUndefined();
    expect(result.productSimilarity).toBe(0);
    expect(result.differentiationOpportunities).toEqual([]);
    expect(result.confidence).toBe(0);
    expect(result.evidenceIds).toEqual(['ev-1']);
    expect(result.warnings.some((warning) => warning.code === 'empty-listings')).toBe(true);
    expect(Number.isNaN(result.productSimilarity)).toBe(false);
    expect(Number.isNaN(result.confidence)).toBe(false);
  });

  it('describes a single observed listing', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          {
            id: 'l1',
            title: 'Leather Dog Collar',
            price: { amount: 25, currency: 'USD' },
            reviewCount: 10,
            seller: { externalId: 's1' },
          },
        ],
      }),
    );

    expect(result.listingCount).toBe(1);
    expect(result.sellerCount).toBe(1);
    expect(result.topProducts).toEqual(['l1']);
    expect(result.topSellers).toEqual(['s1']);
    expect(result.concentration).toMatchObject({
      basis: 'review_concentration',
      hhi: 10000,
      topN: 1,
      topShare: 1,
      reviewCount: 10,
      listingCount: 1,
      normalized: false,
    });
    expect(result.priceDistribution.currency).toBe('USD');
    expect(result.priceDistribution.median).toBe(25);
    expect(result.confidence).toBe(1);
    expect(result.productSimilarity).toBe(0);
    expect(result.differentiationOpportunities).toEqual([]);
  });

  it('computes review concentration without calling it sales share', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          {
            id: 'l1',
            title: 'Leather Dog Collar',
            price: { amount: 15, currency: 'USD' },
            reviewCount: 30,
            seller: { externalId: 's1' },
          },
          {
            id: 'l2',
            title: 'Nylon Dog Collar',
            price: { amount: 15, currency: 'USD' },
            reviewCount: 10,
            seller: { externalId: 's2' },
          },
        ],
      }),
    );

    expect(result.topProducts).toEqual(['l1', 'l2']);
    expect(result.topSellers).toEqual(['s1', 's2']);
    expect(result.concentration).toMatchObject({
      basis: 'review_concentration',
      hhi: 6250,
      topN: 2,
      topShare: 1,
      reviewCount: 40,
      normalized: false,
    });
    expect(result.concentration?.warnings).toEqual([]);
  });

  it('breaks score ties deterministically by title', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'b', title: 'Bravo Collar', reviewCount: 5 },
          { id: 'a', title: 'Alpha Collar', reviewCount: 5 },
        ],
      }),
    );

    expect(result.topProducts).toEqual(['a', 'b']);
  });

  it('aggregates review counts per seller and reports seller count', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'l1', title: 'A', reviewCount: 10, seller: { externalId: 's1' } },
          { id: 'l2', title: 'B', reviewCount: 5, seller: { externalId: 's2' } },
          { id: 'l3', title: 'C', reviewCount: 7, seller: { externalId: 's1' } },
        ],
      }),
    );

    expect(result.sellerCount).toBe(2);
    expect(result.topSellers).toEqual(['s1', 's2']);
    expect(result.concentration?.reviewCount).toBe(22);
  });

  it('can derive listing review volume from review rows when listing counts are absent', () => {
    const result = analyzeCompetition(
      input({
        listings: [{ id: 'l1', title: 'Leather Dog Collar' }],
        reviews: [
          { id: 'r1', listingId: 'l1', content: 'Nice' },
          { id: 'r2', listingId: 'l1', content: 'Good' },
        ],
      }),
    );

    expect(result.concentration).toMatchObject({
      hhi: 10000,
      reviewCount: 2,
      topShare: 1,
    });
  });

  it('returns no concentration when review data is unavailable', () => {
    const result = analyzeCompetition(
      input({ listings: [{ id: 'l1', title: 'Leather Dog Collar' }] }),
    );

    expect(result.concentration).toBeUndefined();
    expect(result.warnings.some((warning) => warning.code === 'no-review-data')).toBe(true);
  });

  it('keeps the dominant currency and warns about mixed currencies', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'l1', title: 'A', price: { amount: 10, currency: 'USD' }, reviewCount: 1 },
          { id: 'l2', title: 'B', price: { amount: 30, currency: 'USD' }, reviewCount: 1 },
          { id: 'l3', title: 'C', price: { amount: 100, currency: 'EUR' }, reviewCount: 1 },
        ],
      }),
    );

    expect(result.priceDistribution.currency).toBe('USD');
    expect(result.priceDistribution.values).toEqual([10, 30]);
    expect(result.priceDistribution.median).toBe(20);
    expect(result.warnings.some((warning) => warning.code === 'mixed-currencies')).toBe(true);
  });

  it('detects an empty price band with evidence', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'p1', title: 'A', price: { amount: 10, currency: 'USD' }, reviewCount: 5 },
          { id: 'p2', title: 'B', price: { amount: 11, currency: 'USD' }, reviewCount: 5 },
          { id: 'p3', title: 'C', price: { amount: 12, currency: 'USD' }, reviewCount: 5 },
          { id: 'p4', title: 'D', price: { amount: 60, currency: 'USD' }, reviewCount: 5 },
          { id: 'p5', title: 'E', price: { amount: 61, currency: 'USD' }, reviewCount: 5 },
        ],
      }),
    );

    const priceGap = result.differentiationOpportunities.find((item) =>
      item.includes('Price band'),
    );

    expect(priceGap).toBeDefined();
    expect(priceGap).toContain('evidence');
    expect(priceGap).toContain('USD');
  });

  it('detects an unused combination of common attributes with evidence', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          {
            id: 'a1',
            title: 'Red Collar',
            attributes: { color: 'red' },
            price: { amount: 15, currency: 'USD' },
            reviewCount: 1,
          },
          {
            id: 'a2',
            title: 'Red Leash',
            attributes: { color: 'red' },
            price: { amount: 15, currency: 'USD' },
            reviewCount: 1,
          },
          {
            id: 'a3',
            title: 'Large Collar',
            attributes: { size: 'large' },
            price: { amount: 15, currency: 'USD' },
            reviewCount: 1,
          },
          {
            id: 'a4',
            title: 'Large Bowl',
            attributes: { size: 'large' },
            price: { amount: 15, currency: 'USD' },
            reviewCount: 1,
          },
        ],
      }),
    );

    const attributeGap = result.differentiationOpportunities.find((item) =>
      item.includes('Attribute combination'),
    );

    expect(attributeGap).toBeDefined();
    expect(attributeGap).toContain('color=red');
    expect(attributeGap).toContain('size=large');
    expect(attributeGap).toContain('evidence');
  });

  it('detects a frequent review theme that no title covers', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'l1', title: 'Leather Dog Collar', price: { amount: 20, currency: 'USD' } },
          { id: 'l2', title: 'Leather Cat Collar', price: { amount: 20, currency: 'USD' } },
        ],
        reviews: [
          { id: 'r1', listingId: 'l1', content: 'The collar is waterproof' },
          { id: 'r2', listingId: 'l1', content: 'Waterproof and sturdy' },
          { id: 'r3', listingId: 'l2', content: 'I love it' },
          { id: 'r4', listingId: 'l2', content: 'Great collar' },
        ],
      }),
    );

    const themeGap = result.differentiationOpportunities.find((item) =>
      item.includes('Review theme'),
    );

    expect(themeGap).toBeDefined();
    expect(themeGap).toContain('waterproof');
    expect(themeGap).toContain('evidence');
  });

  it('is deterministic across repeated runs', () => {
    const competitionInput = input({
      listings: [
        { id: 'l1', title: 'Zeta Collar', reviewCount: 7, seller: { externalId: 's2' } },
        { id: 'l2', title: 'Alpha Collar', reviewCount: 7, seller: { externalId: 's1' } },
      ],
      reviews: [{ id: 'r1', listingId: 'l1', content: 'Great collar' }],
      evidenceIds: ['ev-2', 'ev-1', 'ev-2'],
    });

    const first = analyzeCompetition(competitionInput);
    const second = analyzeCompetition(competitionInput);

    expect(second).toEqual(first);
    expect(first.evidenceIds).toEqual(['ev-2', 'ev-1']);
  });
});
