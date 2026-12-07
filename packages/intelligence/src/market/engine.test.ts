import { describe, expect, it } from 'vitest';

import { validateMarket } from './engine.ts';
import { computeSeasonality } from './seasonality.ts';

const PERIOD = {
  start: '2026-01-01T00:00:00.000Z',
  end: '2027-01-01T00:00:00.000Z',
};

function monthlyObservations(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    keywordId: 'k1',
    observedAt: new Date(Date.UTC(2026, index, 1)).toISOString(),
    searchVolume: 100 + index * 10,
    sourceType: 'third_party',
    evidenceIds: [`e${index + 1}`],
  }));
}

describe('validateMarket search demand and growth', () => {
  it('sums the latest search volume per keyword and reports sample size', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: [
        {
          keywordId: 'k1',
          observedAt: '2026-01-01T00:00:00.000Z',
          searchVolume: 100,
          sourceType: 'third_party',
          evidenceIds: ['e1'],
        },
        {
          keywordId: 'k1',
          observedAt: '2026-02-01T00:00:00.000Z',
          searchVolume: 120,
          sourceType: 'third_party',
          evidenceIds: ['e2'],
        },
        {
          keywordId: 'k2',
          observedAt: '2026-02-01T00:00:00.000Z',
          searchVolume: 30,
          sourceType: 'third_party',
          evidenceIds: ['e3'],
        },
      ],
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.searchDemand?.value).toBe(150);
    expect(metrics.searchDemand?.unit).toBe('searches');
    expect(metrics.searchDemand?.methodology).toContain('2 keywords');
    expect(metrics.searchDemand?.evidenceIds).toEqual(['e1', 'e2', 'e3']);
    expect(metrics.searchDemand?.confidence).toBeLessThan(1);
  });

  it('computes growth from the first and last time point with a sample count', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: [
        {
          keywordId: 'k1',
          observedAt: '2026-02-01T00:00:00.000Z',
          searchVolume: 150,
          sourceType: 'third_party',
        },
        {
          keywordId: 'k1',
          observedAt: '2026-01-01T00:00:00.000Z',
          searchVolume: 100,
          sourceType: 'third_party',
        },
      ],
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.growthRate?.value).toBeCloseTo(0.5);
    expect(metrics.growthRate?.unit).toBe('ratio');
    expect(metrics.growthRate?.methodology).toContain('2 time points');
    expect(metrics.growthRate?.confidence).toBeLessThan(1);
  });

  it('does not compute growth from a single time point', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: [
        {
          keywordId: 'k1',
          observedAt: '2026-01-01T00:00:00.000Z',
          searchVolume: 100,
          sourceType: 'third_party',
        },
      ],
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.growthRate).toBeUndefined();
    expect(metrics.warnings).toContain('growth rate requires at least two time points');
  });

  it('does not compute growth from a zero baseline', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: [
        {
          keywordId: 'k1',
          observedAt: '2026-01-01T00:00:00.000Z',
          searchVolume: 0,
          sourceType: 'third_party',
        },
        {
          keywordId: 'k1',
          observedAt: '2026-02-01T00:00:00.000Z',
          searchVolume: 50,
          sourceType: 'third_party',
        },
      ],
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.growthRate).toBeUndefined();
    expect(metrics.warnings).toContain('growth rate undefined: zero baseline');
  });
});

describe('validateMarket sales estimates', () => {
  it('uses only estimates that carry a methodology and provenance', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      currency: 'USD',
      period: PERIOD,
      listings: [],
      keywordObservations: [],
      salesEstimates: [
        {
          unitsSold: 1200,
          revenue: 23988,
          methodology: 'review velocity model v1',
          confidence: 0.6,
          sourceType: 'estimated',
          evidenceIds: ['e2'],
        },
      ],
      evidenceIds: ['e1'],
    });

    expect(metrics.estimatedSales?.value).toBe(1200);
    expect(metrics.estimatedSales?.unit).toBe('units');
    expect(metrics.estimatedSales?.methodology).toContain('review velocity model v1');
    expect(metrics.estimatedSales?.sourceType).toBe('estimated');
    expect(metrics.estimatedSales?.confidence).toBe(0.6);
    expect(metrics.estimatedSales?.evidenceIds).toEqual(['e2']);

    expect(metrics.estimatedRevenue?.value).toBe(23988);
    expect(metrics.estimatedRevenue?.unit).toBe('USD');
    expect(metrics.estimatedRevenue?.methodology).toContain('review velocity model v1');
  });

  it('takes the median across multiple sourced estimates', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: [],
      salesEstimates: [
        { unitsSold: 100, methodology: 'model a', confidence: 0.5, sourceType: 'estimated' },
        { unitsSold: 200, methodology: 'model b', confidence: 0.7, sourceType: 'estimated' },
        { unitsSold: 900, methodology: 'model c', confidence: 0.4, sourceType: 'estimated' },
      ],
      evidenceIds: [],
    });

    expect(metrics.estimatedSales?.value).toBe(200);
    expect(metrics.estimatedSales?.confidence).toBe(0.4);
    expect(metrics.estimatedSales?.methodology).toContain('3 estimates');
    expect(metrics.estimatedSales?.methodology).toContain('model a');
    expect(metrics.estimatedSales?.methodology).toContain('model b');
    expect(metrics.estimatedSales?.methodology).toContain('model c');
  });
});

describe('validateMarket seasonality', () => {
  it('computes a monthly index once a full year is observed', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: monthlyObservations(12),
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.seasonality?.monthsObserved).toBe(12);
    expect(metrics.seasonality?.monthlyIndex).toHaveLength(12);
    expect(metrics.seasonality?.peakMonth).toBe(12);
    expect(metrics.seasonality?.troughMonth).toBe(1);
    expect(metrics.seasonality?.confidence).toBeLessThan(1);
    expect(metrics.seasonality?.methodology).toContain('monthly average');
  });

  it('returns undefined with a warning when fewer than 12 months exist', () => {
    const metrics = validateMarket({
      nicheId: 'niche-1',
      market: 'US',
      period: PERIOD,
      listings: [],
      keywordObservations: monthlyObservations(11),
      salesEstimates: [],
      evidenceIds: [],
    });

    expect(metrics.seasonality).toBeUndefined();
    expect(metrics.warnings).toContain('seasonality requires at least 12 months of observations');
  });
});

describe('computeSeasonality', () => {
  it('returns undefined for fewer than 12 distinct months', () => {
    expect(
      computeSeasonality(
        Array.from({ length: 11 }, (_, index) => ({
          observedAt: new Date(Date.UTC(2026, index, 1)).toISOString(),
          value: 100 + index,
        })),
      ),
    ).toBeUndefined();
  });

  it('does not count multiple observations in one month as multiple months', () => {
    const observations = Array.from({ length: 12 }, (_, index) => ({
      observedAt: '2026-01-01T00:00:00.000Z',
      value: 100 + index,
    }));

    expect(computeSeasonality(observations)).toBeUndefined();
  });

  it('ignores non-finite and unparseable observations', () => {
    const observations = [
      ...Array.from({ length: 12 }, (_, index) => ({
        observedAt: new Date(Date.UTC(2026, index, 1)).toISOString(),
        value: 100,
      })),
      { observedAt: 'not-a-date', value: 100 },
      { observedAt: '2026-06-01T00:00:00.000Z', value: Number.NaN },
    ];

    const result = computeSeasonality(observations);
    expect(result?.sampleSize).toBe(12);
    expect(result?.monthlyIndex.every((month) => month.index === 1)).toBe(true);
  });
});
