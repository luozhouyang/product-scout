import { describe, expect, it } from 'vitest';

import { analyzeCompetition, type CompetitionInput, type CompetitionResult } from './engine.ts';

function input(overrides: Partial<CompetitionInput> = {}): CompetitionInput {
  return {
    nicheId: 'niche-1',
    listings: [],
    reviews: [],
    evidenceIds: [],
    ...overrides,
  };
}

function warningCodes(result: CompetitionResult): string[] {
  return (result.warnings ?? []).map((warning) => warning.code);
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
    expect(warningCodes(result)).toContain('empty-listings');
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
      volumeBasis: 'declared_review_count',
      hhi: 10000,
      topN: 1,
      topShare: 1,
      reviewCount: 10,
      listingCount: 1,
      observedListingCount: 1,
      reviewCoverage: 1,
      normalized: false,
    });
    expect(result.priceDistribution.currency).toBe('USD');
    expect(result.priceDistribution.median).toBe(25);
    expect(result.confidence).toBe(1);
    expect(result.productSimilarity).toBe(0);
    expect(result.differentiationOpportunities).toEqual([]);
    expect(warningCodes(result)).not.toContain('partial-review-data');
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
      volumeBasis: 'declared_review_count',
      hhi: 6250,
      topN: 2,
      topShare: 1,
      reviewCount: 40,
      observedListingCount: 2,
      reviewCoverage: 1,
      normalized: false,
    });
    expect(result.concentration?.warnings).toEqual([]);
  });

  it('breaks score ties deterministically by title then key', () => {
    const byTitle = analyzeCompetition(
      input({
        listings: [
          { id: 'b', title: 'Bravo Collar', reviewCount: 5 },
          { id: 'a', title: 'Alpha Collar', reviewCount: 5 },
        ],
      }),
    );
    const byKey = analyzeCompetition(
      input({
        listings: [
          { id: 'b', title: 'Same Collar', reviewCount: 5 },
          { id: 'a', title: 'Same Collar', reviewCount: 5 },
        ],
      }),
    );

    expect(byTitle.topProducts).toEqual(['a', 'b']);
    expect(byKey.topProducts).toEqual(['a', 'b']);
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

  it('keeps the same seller external id on different platforms distinct', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          {
            id: 'l1',
            platform: 'etsy',
            title: 'A',
            reviewCount: 5,
            seller: { externalId: 'shared' },
          },
          {
            id: 'l2',
            platform: 'temu',
            title: 'B',
            reviewCount: 3,
            seller: { externalId: 'shared' },
          },
        ],
      }),
    );

    expect(result.sellerCount).toBe(2);
    expect(result.topSellers).toEqual(['etsy:shared', 'temu:shared']);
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
      basis: 'review_concentration',
      volumeBasis: 'supplied_review_rows',
      hhi: 10000,
      reviewCount: 2,
      topShare: 1,
      observedListingCount: 1,
      reviewCoverage: 1,
    });
  });

  it('matches review rows to the canonical normalized listing shape without an id', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          {
            platform: 'etsy',
            externalId: 'ext-1',
            title: 'Leather Collar',
            price: { amount: 20, currency: 'USD' },
          },
          {
            platform: 'etsy',
            externalId: 'ext-2',
            title: 'Nylon Collar',
            price: { amount: 25, currency: 'USD' },
          },
        ],
        reviews: [
          { id: 'r1', listingId: 'etsy:ext-1', content: 'Nice' },
          { id: 'r2', listingId: 'ext-1', content: 'Great' },
          { id: 'r3', listingId: 'etsy:ext-2', content: 'Ok' },
        ],
      }),
    );

    expect(result.topProducts).toEqual(['etsy:ext-1', 'etsy:ext-2']);
    expect(result.concentration).toMatchObject({
      volumeBasis: 'supplied_review_rows',
      hhi: 5555.5556,
      reviewCount: 3,
      observedListingCount: 2,
      reviewCoverage: 1,
      topShare: 1,
    });
    expect(warningCodes(result)).not.toContain('unlinked-review-rows');
  });

  it('de-duplicates repeated review rows by review id', () => {
    const result = analyzeCompetition(
      input({
        listings: [{ id: 'l1', title: 'Leather Dog Collar' }],
        reviews: [
          { id: 'r1', listingId: 'l1', content: 'Nice' },
          { id: 'r1', listingId: 'l1', content: 'Nice' },
          { id: 'r2', listingId: 'l1', content: 'Good' },
        ],
      }),
    );

    expect(result.concentration?.reviewCount).toBe(2);
    expect(warningCodes(result)).toContain('duplicate-review-rows');
  });

  it('warns about review rows that cannot be linked to a listing', () => {
    const result = analyzeCompetition(
      input({
        listings: [{ id: 'l1', title: 'Leather Dog Collar' }],
        reviews: [{ id: 'r1', listingId: 'ghost', content: 'Nice' }],
      }),
    );

    expect(result.concentration).toBeUndefined();
    expect(result.topProducts).toEqual([]);
    expect(warningCodes(result)).toContain('unlinked-review-rows');
    expect(warningCodes(result)).toContain('no-review-data');
  });

  it('returns no concentration and no rankings when review data is unavailable', () => {
    const result = analyzeCompetition(
      input({ listings: [{ id: 'l1', title: 'Leather Dog Collar' }] }),
    );

    expect(result.concentration).toBeUndefined();
    expect(result.topProducts).toEqual([]);
    expect(result.topSellers).toEqual([]);
    expect(warningCodes(result)).toContain('no-review-data');
  });

  it('uses declared counts exclusively when both declared counts and review rows exist', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          {
            id: 'declared',
            title: 'Declared Volume',
            price: { amount: 10, currency: 'USD' },
            reviewCount: 1000,
            seller: { externalId: 's1' },
          },
          {
            id: 'rows',
            title: 'Rows Only',
            price: { amount: 10, currency: 'USD' },
            seller: { externalId: 's2' },
          },
        ],
        reviews: [
          { id: 'r1', listingId: 'rows' },
          { id: 'r2', listingId: 'rows' },
          { id: 'r3', listingId: 'rows' },
          { id: 'r4', listingId: 'rows' },
          { id: 'r5', listingId: 'rows' },
        ],
      }),
    );

    expect(result.concentration).toMatchObject({
      volumeBasis: 'declared_review_count',
      hhi: 10000,
      topN: 1,
      topShare: 1,
      reviewCount: 1000,
      observedListingCount: 1,
      reviewCoverage: 0.5,
    });
    expect(result.topProducts).toEqual(['declared']);
    expect(result.topSellers).toEqual(['s1']);
    expect(result.sellerCount).toBe(2);
    expect(warningCodes(result)).toContain('mixed-review-basis');
    expect(warningCodes(result)).toContain('partial-review-data');
  });

  it('reports partial review coverage when only 1 of 10 listings is observed', () => {
    const listings = Array.from({ length: 10 }, (_, index) => ({
      id: `l${index}`,
      title: `Listing ${index}`,
      price: { amount: 10, currency: 'USD' },
      ...(index === 0 ? { reviewCount: 10 } : {}),
    }));
    const result = analyzeCompetition(input({ listings }));

    expect(result.concentration).toMatchObject({
      volumeBasis: 'declared_review_count',
      hhi: 10000,
      topN: 1,
      topShare: 1,
      reviewCount: 10,
      listingCount: 10,
      observedListingCount: 1,
      reviewCoverage: 0.1,
    });
    expect(result.topProducts).toEqual(['l0']);
    expect(warningCodes(result)).toContain('partial-review-data');
  });

  it('treats a declared zero review count as observed rather than missing', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'zero', title: 'Zero Reviews', reviewCount: 0 },
          { id: 'five', title: 'Five Reviews', reviewCount: 5 },
        ],
      }),
    );

    expect(result.concentration).toMatchObject({
      observedListingCount: 2,
      reviewCoverage: 1,
      topN: 2,
      hhi: 10000,
      reviewCount: 5,
    });
    expect(result.topProducts).toEqual(['five', 'zero']);
    expect(warningCodes(result)).not.toContain('partial-review-data');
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
    expect(warningCodes(result)).toContain('mixed-currencies');
  });

  it('does not stamp a sentinel currency when listings omit the currency', () => {
    const result = analyzeCompetition(
      input({
        listings: [
          { id: 'l1', title: 'A', price: { amount: 10 }, reviewCount: 1 },
          { id: 'l2', title: 'B', price: { amount: 20 }, reviewCount: 1 },
        ],
      }),
    );

    expect(result.priceDistribution.currency).toBeUndefined();
    expect(result.priceDistribution.values).toEqual([10, 20]);
    expect(warningCodes(result)).toContain('missing-currency');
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
    expect(priceGap).toContain('Price band USD 20.2-30.4');
    expect(priceGap).toContain('5 priced listings');
    expect(priceGap).toContain('observed range USD 10-61');
    expect(priceGap).toContain('evidence');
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
    expect(attributeGap).toContain('"color=red" + "size=large"');
    expect(attributeGap).toContain('none of the 4 listings');
    expect(attributeGap).toContain('"color=red" in 2 listings');
    expect(attributeGap).toContain('"size=large" in 2 listings');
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
    expect(themeGap).toContain('Review theme "waterproof" appears in 2 of 4 reviews');
    expect(themeGap).toContain('listing title');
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
