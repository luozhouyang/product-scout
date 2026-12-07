import { describe, expect, it } from 'vitest';

import { assessQuality } from './quality/quality-assessor.ts';

describe('assessQuality', () => {
  it('does not let complete listing data imply reliable sales data', () => {
    const quality = assessQuality({
      requiredFields: ['title', 'price', 'url'],
      presentFields: ['title', 'price', 'url', 'rating', 'reviewCount'],
      fieldConfidences: { title: 1, price: 1, url: 1, rating: 0.8, reviewCount: 0.8 },
      salesEstimateConfidence: undefined,
    });

    expect(quality.completeness).toBe(1);
    expect(quality.confidence).toBeLessThan(1);
    expect(quality.warnings).toContain('sales estimate unavailable');
  });

  it('reports missing required fields and stale data', () => {
    const quality = assessQuality({
      requiredFields: ['title', 'price', 'url'],
      presentFields: ['title', 'url'],
      fieldConfidences: { title: 1, url: 1 },
      salesEstimateConfidence: 0.6,
      lastUpdatedAt: '2026-06-01T00:00:00.000Z',
      now: '2026-12-07T00:00:00.000Z',
      sourceType: 'marketplace',
    });

    expect(quality.completeness).toBeCloseTo(2 / 3);
    expect(quality.freshness).toBeLessThan(0.1);
    expect(quality.sourceReliability).toBe(0.9);
    expect(quality.warnings).toContain('missing required field: price');
    expect(quality.warnings).toContain('data older than 90 days');
  });

  it('maps source types to reliability scores', () => {
    const base = {
      requiredFields: ['title'],
      presentFields: ['title'],
      fieldConfidences: { title: 1 },
      salesEstimateConfidence: 1,
    };

    expect(assessQuality({ ...base, sourceType: 'official' }).sourceReliability).toBe(1);
    expect(assessQuality({ ...base, sourceType: 'third_party' }).sourceReliability).toBe(0.7);
    expect(assessQuality({ ...base, sourceType: 'estimated' }).sourceReliability).toBe(0.5);
    expect(assessQuality({ ...base, sourceType: 'inferred' }).sourceReliability).toBe(0.35);
    expect(assessQuality({ ...base, sourceType: 'user_provided' }).sourceReliability).toBe(0.8);
  });

  it('clamps freshness to the inclusive 0..1 range', () => {
    const quality = assessQuality({
      requiredFields: [],
      presentFields: [],
      now: '2026-12-07T00:00:00.000Z',
      lastUpdatedAt: '2026-12-07T00:00:00.000Z',
      salesEstimateConfidence: 1,
    });

    expect(quality.freshness).toBe(1);
    expect(quality.completeness).toBe(1);
  });

  it('never reports high confidence for empty or blank records', () => {
    const empty = assessQuality({
      requiredFields: [],
      presentFields: [],
      salesEstimateConfidence: 1,
    });
    expect(empty.confidence).toBe(0);

    const blank = assessQuality({
      requiredFields: ['title'],
      presentFields: ['title'],
      blankFields: ['title'],
      fieldConfidences: { title: 1 },
      salesEstimateConfidence: 1,
    });
    expect(blank.completeness).toBe(0);
    expect(blank.confidence).toBe(0);
    expect(blank.warnings).toContain('blank required field: title');

    const partial = assessQuality({
      requiredFields: ['title', 'price'],
      presentFields: ['title'],
      fieldConfidences: { title: 1 },
      salesEstimateConfidence: 1,
    });
    expect(partial.completeness).toBe(0.5);
    expect(partial.confidence).toBeLessThanOrEqual(0.5);
  });

  it('does not treat missing timestamps as perfectly fresh', () => {
    const quality = assessQuality({
      requiredFields: ['title'],
      presentFields: ['title'],
      fieldConfidences: { title: 1 },
      salesEstimateConfidence: 1,
    });

    expect(quality.freshness).toBeLessThan(1);
    expect(quality.warnings).toContain('freshness unknown');
  });
});
