import { describe, expect, it } from 'vitest';

import { clusterListings } from './clustering.ts';
import { discoverProductOpportunities } from './engine.ts';
import { classifyTrend } from './trend.ts';

describe('discovery', () => {
  it('classifies a rising keyword series', () => {
    expect(
      classifyTrend([
        { observedAt: '2026-09-01T00:00:00.000Z', value: 10 },
        { observedAt: '2026-10-01T00:00:00.000Z', value: 20 },
        { observedAt: '2026-11-01T00:00:00.000Z', value: 35 },
      ]),
    ).toBe('rising');
  });

  it('returns unknown with fewer than two points', () => {
    expect(classifyTrend([{ observedAt: '2026-11-01T00:00:00.000Z', value: 10 }])).toBe('unknown');
  });

  it('clusters similar listing titles', () => {
    const clusters = clusterListings([
      { id: '1', title: 'minimalist botanical wall art print' },
      { id: '2', title: 'botanical wall art minimalist print' },
      { id: '3', title: 'industrial metal desk lamp' },
    ]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0]?.listingIds).toEqual(['1', '2']);
  });
});

describe('discoverProductOpportunities', () => {
  it('returns an evidence-backed rising niche for a coherent cluster', () => {
    const results = discoverProductOpportunities({
      keywordObservations: [
        {
          keyword: 'botanical wall art',
          observedAt: '2026-11-01T00:00:00.000Z',
          value: 40,
          evidenceId: 'e-keyword',
        },
      ],
      trendObservations: [
        {
          keyword: 'botanical wall art',
          observedAt: '2026-09-01T00:00:00.000Z',
          value: 10,
          evidenceId: 'e-trend-1',
        },
        {
          keyword: 'botanical wall art',
          observedAt: '2026-10-01T00:00:00.000Z',
          value: 20,
          evidenceId: 'e-trend-2',
        },
        {
          keyword: 'botanical wall art',
          observedAt: '2026-11-01T00:00:00.000Z',
          value: 35,
          evidenceId: 'e-trend-3',
        },
      ],
      listings: [
        {
          id: 'l1',
          title: 'minimalist botanical wall art print',
          keyword: 'botanical wall art',
          evidenceId: 'e-listing-1',
        },
        {
          id: 'l2',
          title: 'botanical wall art minimalist print',
          keyword: 'botanical wall art',
          evidenceId: 'e-listing-2',
        },
      ],
      reviews: [
        {
          id: 'r1',
          listingId: 'l1',
          rating: 5,
          content: 'Beautiful print, exactly as described.',
          evidenceId: 'e-review-1',
        },
      ],
    });

    expect(results).toHaveLength(1);
    const [result] = results;
    expect(result).toBeDefined();
    if (!result) {
      throw new Error('expected one discovery result');
    }

    expect(result.trendDirection).toBe('rising');
    expect(result.nicheId).toMatch(/^niche:/);
    expect(result.nicheName.length).toBeGreaterThan(0);
    expect(result.keywords.length).toBeGreaterThan(0);
    expect(result.relatedProducts).toEqual([
      'minimalist botanical wall art print',
      'botanical wall art minimalist print',
    ]);
    expect(result.opportunityHypothesis.length).toBeGreaterThan(0);
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThanOrEqual(1);

    const evidenceIds = result.demandSignals.map((signal) => signal.evidenceId);
    expect(evidenceIds).toEqual(
      expect.arrayContaining([
        'e-listing-1',
        'e-listing-2',
        'e-review-1',
        'e-keyword',
        'e-trend-1',
        'e-trend-2',
        'e-trend-3',
      ]),
    );
  });

  it('does not turn an isolated listing into a niche', () => {
    const results = discoverProductOpportunities({
      trendObservations: [
        {
          keyword: 'desk lamp',
          observedAt: '2026-09-01T00:00:00.000Z',
          value: 10,
          evidenceId: 'e-trend-1',
        },
        {
          keyword: 'desk lamp',
          observedAt: '2026-10-01T00:00:00.000Z',
          value: 25,
          evidenceId: 'e-trend-2',
        },
      ],
      listings: [
        { id: 'l1', title: 'industrial metal desk lamp', evidenceId: 'e-listing-1' },
        { id: 'l2', title: 'minimalist ceramic plant pot', evidenceId: 'e-listing-2' },
      ],
      reviews: [],
    });

    expect(results).toEqual([]);
  });

  it('reports unknown trend when there are not enough trend points', () => {
    const results = discoverProductOpportunities({
      trendObservations: [
        {
          keyword: 'botanical wall art',
          observedAt: '2026-11-01T00:00:00.000Z',
          value: 35,
          evidenceId: 'e-trend-1',
        },
      ],
      listings: [
        { id: 'l1', title: 'minimalist botanical wall art print', evidenceId: 'e-listing-1' },
        { id: 'l2', title: 'botanical wall art minimalist print', evidenceId: 'e-listing-2' },
      ],
      reviews: [],
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.trendDirection).toBe('unknown');
    expect(results[0]?.opportunityHypothesis).not.toMatch(/rising/i);
  });

  it('omits clusters that have no evidence references', () => {
    const results = discoverProductOpportunities({
      listings: [
        { id: 'l1', title: 'minimalist botanical wall art print' },
        { id: 'l2', title: 'botanical wall art minimalist print' },
      ],
      reviews: [],
    });

    expect(results).toEqual([]);
  });

  it('is deterministic for the same input', () => {
    const input = {
      keywordObservations: [
        {
          keyword: 'botanical wall art',
          observedAt: '2026-10-01T00:00:00.000Z',
          value: 20,
          evidenceId: 'e-keyword',
        },
      ],
      trendObservations: [
        {
          keyword: 'botanical wall art',
          observedAt: '2026-09-01T00:00:00.000Z',
          value: 10,
          evidenceId: 'e-trend-1',
        },
        {
          keyword: 'botanical wall art',
          observedAt: '2026-10-01T00:00:00.000Z',
          value: 20,
          evidenceId: 'e-trend-2',
        },
      ],
      listings: [
        { id: 'l1', title: 'minimalist botanical wall art print', evidenceId: 'e-listing-1' },
        { id: 'l2', title: 'botanical wall art minimalist print', evidenceId: 'e-listing-2' },
      ],
      reviews: [],
    } as const;

    expect(discoverProductOpportunities(input)).toEqual(discoverProductOpportunities(input));
  });
});
