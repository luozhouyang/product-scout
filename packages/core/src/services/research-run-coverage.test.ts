import { describe, expect, it } from 'vitest';

import { computeCoverage, deriveGaps, deriveUnknowns } from './research-run-coverage.ts';

const listings = [
  { id: 'l1', platformId: 'etsy', price: 20, sellerId: 's1' },
  { id: 'l2', platformId: 'etsy', price: 30, sellerId: 's1' },
  { id: 'l3', platformId: 'temu', sellerId: 's2' },
];

function input(listingRows = listings) {
  return {
    platforms: ['etsy'],
    listings: listingRows,
    observationsFor: (id: string) => (id === 'l1' ? [{ observedAt: '2026-12-01T00:00:00Z' }, { observedAt: '2026-12-08T00:00:00Z' }] : []),
    reviewsFor: (id: string) => (id === 'l1' ? [{}, {}] : []),
  };
}

describe('research coverage', () => {
  it('scopes by platform and reports price coverage', () => {
    const coverage = computeCoverage(input());
    expect(coverage.listings).toBe(2);
    expect(coverage.priced).toBe(1);
    expect(coverage.sellers).toBe(1);
    expect(coverage.observationPoints).toBe(2);
    expect(coverage.reviews).toBe(2);
  });

  it('derives gaps with actionable next calls', () => {
    const coverage = computeCoverage(input([]));
    const gaps = deriveGaps(coverage, []);
    expect(gaps.map((gap) => gap.code)).toEqual(['no_listings', 'no_reviews']);
    expect(gaps[0]?.next).toEqual({
      tool: 'search_marketplace_products',
      args: { query: '', platform: 'etsy', limit: 100 },
    });
  });

  it('marks unavailable dimensions as unknown', () => {
    expect(deriveUnknowns(computeCoverage(input()))).toEqual([]);
    expect(deriveUnknowns(computeCoverage(input([])))).toContain('listings');
  });
});
