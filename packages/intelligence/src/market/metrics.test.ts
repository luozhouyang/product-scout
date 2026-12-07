import { describe, expect, it } from 'vitest';

import { validateMarket } from './engine.ts';
import { buildMetricValue } from './metrics.ts';

const PERIOD = {
  start: '2026-09-01T00:00:00.000Z',
  end: '2026-12-01T00:00:00.000Z',
};

describe('validateMarket', () => {
  it('does not fabricate sales when no sales source exists', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [{ reviewCount: 12, price: 19.99 }],
      keywordObservations: [],
      salesEstimates: [],
      evidenceIds: ['e1'],
    });
    expect(metrics.estimatedSales).toBeUndefined();
    expect(metrics.estimatedRevenue).toBeUndefined();
    expect(metrics.confidence).toBeLessThan(1);
    expect(metrics.warnings).toContain('estimated sales unavailable: no sales estimates provided');
  });

  it('computes median listing price from observed data', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [
        { reviewCount: 1, price: 10 },
        { reviewCount: 2, price: 20 },
        { reviewCount: 3, price: 30 },
      ],
      keywordObservations: [],
      salesEstimates: [],
      evidenceIds: ['e1'],
    });
    expect(metrics.listingCount?.value).toBe(3);
  });

  it('derives price metrics from observed listing prices only', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      currency: 'USD',
      period: PERIOD,
      listings: [
        { reviewCount: 1, price: 10 },
        { reviewCount: 2, price: 20 },
        { reviewCount: 3, price: 30 },
      ],
      keywordObservations: [],
      salesEstimates: [],
      evidenceIds: ['e1'],
    });

    expect(metrics.medianPrice?.value).toBe(20);
    expect(metrics.medianPrice?.unit).toBe('USD');
    expect(metrics.priceDistribution?.median).toBe(20);
    expect(metrics.priceDistribution?.min).toBe(10);
    expect(metrics.priceDistribution?.max).toBe(30);
    expect(metrics.priceDistribution?.p25).toBe(15);
    expect(metrics.priceDistribution?.p75).toBe(25);
    expect(metrics.priceDistribution?.sampleSize).toBe(3);
    expect(metrics.reviewCount?.value).toBe(6);
  });

  it('reports insufficient data instead of inventing metrics for empty input', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: [],
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.status).toBe('insufficient_data');
    expect(metrics.confidence).toBe(0);
    expect(metrics.warnings.length).toBeGreaterThan(0);
    expect(metrics.listingCount).toBeUndefined();
    expect(metrics.medianPrice).toBeUndefined();
    expect(metrics.priceDistribution).toBeUndefined();
    expect(metrics.searchDemand).toBeUndefined();
  });

  it('never lets complete listing data imply sales confidence', () => {
    const listings = Array.from({ length: 50 }, (_, index) => ({
      reviewCount: 100 + index,
      price: 10 + index,
    }));

    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings,
      keywordObservations: [],
      salesEstimates: [],
      evidenceIds: ['e1'],
    });

    expect(metrics.listingCount?.value).toBe(50);
    expect(metrics.estimatedSales).toBeUndefined();
    expect(metrics.estimatedRevenue).toBeUndefined();
    expect(metrics.confidence).toBeLessThan(1);
    expect(metrics.warnings).toContain('estimated sales unavailable: no sales estimates provided');
  });

  it('omits metrics whose observations are missing required fields', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [{ reviewCount: 4 }],
      keywordObservations: [],
      salesEstimates: [{ unitsSold: 900 }],
      evidenceIds: ['e1'],
    });

    expect(metrics.listingCount?.value).toBe(1);
    expect(metrics.reviewCount?.value).toBe(4);
    expect(metrics.medianPrice).toBeUndefined();
    expect(metrics.estimatedSales).toBeUndefined();
    expect(metrics.status).toBe('partial');
    expect(metrics.warnings).toContain(
      'estimated sales unavailable: all estimates lack methodology',
    );
    expect(metrics.warnings).toContain('sales estimates without methodology ignored: 1');
    expect(metrics.warnings).toContain('price metrics unavailable: no observed listing prices');
  });
});

describe('buildMetricValue', () => {
  it('keeps the confidence and provenance supplied by the caller', () => {
    const metric = buildMetricValue({
      value: 1200,
      unit: 'units',
      sourceType: 'estimated',
      methodology: 'review velocity model v1',
      confidence: 0.6,
      evidenceIds: ['e2', 'e2', 'e3'],
    });

    expect(metric.value).toBe(1200);
    expect(metric.sourceType).toBe('estimated');
    expect(metric.methodology).toBe('review velocity model v1');
    expect(metric.confidence).toBe(0.6);
    expect(metric.evidenceIds).toEqual(['e2', 'e3']);
  });

  it('defaults unknown confidence to 0.5 rather than certainty', () => {
    const metric = buildMetricValue({
      value: 3,
      unit: 'listings',
      sourceType: 'marketplace',
    });

    expect(metric.confidence).toBe(0.5);
    expect(metric.confidence).toBeLessThan(1);
    expect(metric.evidenceIds).toEqual([]);
    expect(metric).not.toHaveProperty('methodology');
  });

  it('clamps confidence and rejects non-finite values', () => {
    expect(
      buildMetricValue({ value: 1, unit: 'x', sourceType: 'official', confidence: -1 }).confidence,
    ).toBe(0);
    expect(
      buildMetricValue({ value: 1, unit: 'x', sourceType: 'official', confidence: 2 }).confidence,
    ).toBe(1);
    expect(() =>
      buildMetricValue({ value: Number.NaN, unit: 'x', sourceType: 'official' }),
    ).toThrow(TypeError);
  });
});
