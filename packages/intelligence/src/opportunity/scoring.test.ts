import { describe, expect, it } from 'vitest';

import { handleMissingDimensions } from './missing-data.ts';
import { OPPORTUNITY_DIMENSIONS, OPPORTUNITY_WEIGHTS } from './model.ts';
import { scoreOpportunity } from './scoring.ts';

describe('OPPORTUNITY_WEIGHTS', () => {
  it('uses the §12.1 weights and sums to 1', () => {
    expect(OPPORTUNITY_WEIGHTS).toEqual({
      demand: 0.25,
      growth: 0.15,
      competition: 0.2,
      profitability: 0.25,
      entryFeasibility: 0.15,
    });
    const total = OPPORTUNITY_DIMENSIONS.reduce(
      (sum, dimension) => sum + OPPORTUNITY_WEIGHTS[dimension],
      0,
    );
    expect(total).toBeCloseTo(1, 10);
  });
});

describe('scoreOpportunity', () => {
  it('computes weighted score when all dimensions exist', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-1',
      dimensions: {
        demand: 80,
        growth: 60,
        competition: 70,
        profitability: 90,
        entryFeasibility: 50,
      },
      evidenceConfidence: 0.9,
      evidenceIds: ['e1'],
    });
    expect(score.totalScore).toBeCloseTo(
      80 * 0.25 + 60 * 0.15 + 70 * 0.2 + 90 * 0.25 + 50 * 0.15,
      2,
    );
    expect(score.evidenceConfidence).toBe(0.9);
    expect(score.missingData).toEqual([]);
    expect(score.coverage).toBeCloseTo(1, 6);
    expect(score.status).toBe('scored');
    expect(score.scoreVersion).toBe('opportunity-v1');
  });

  it('does not treat a missing dimension as zero', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-2',
      dimensions: {
        demand: 90,
        growth: undefined,
        competition: 70,
        profitability: 80,
        entryFeasibility: undefined,
      },
      evidenceConfidence: 0.4,
      evidenceIds: ['e1'],
    });
    expect(score.totalScore).toBeCloseTo((90 * 0.25 + 70 * 0.2 + 80 * 0.25) / 0.7, 2);
    expect(score.missingData).toEqual(['growth', 'entryFeasibility']);
    expect(score.coverage).toBeCloseTo(0.7, 2);
    expect(score.status).toBe('low_confidence');
    expect(score.dimensions).toEqual({ demand: 90, competition: 70, profitability: 80 });
    expect('growth' in score.dimensions).toBe(false);
    expect('entryFeasibility' in score.dimensions).toBe(false);
  });

  it('marks insufficient data when coverage is below 60%', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-3',
      dimensions: {
        demand: 90,
        growth: undefined,
        competition: undefined,
        profitability: undefined,
        entryFeasibility: undefined,
      },
      evidenceConfidence: 0.8,
      evidenceIds: ['e1'],
    });
    expect(score.status).toBe('insufficient_data');
    expect(score.coverage).toBeCloseTo(0.25, 6);
    expect(score.missingData).toEqual([
      'growth',
      'competition',
      'profitability',
      'entryFeasibility',
    ]);
  });

  it('never outputs 0 or 100 for missing data', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-4',
      dimensions: {
        demand: undefined,
        growth: undefined,
        competition: undefined,
        profitability: undefined,
        entryFeasibility: undefined,
      },
      evidenceConfidence: 0,
      evidenceIds: [],
    });
    expect(score.totalScore).toBeUndefined();
    expect(score.status).toBe('insufficient_data');
    expect(score.coverage).toBe(0);
    expect(score.dimensions).toEqual({});
    expect(score.missingData).toEqual([...OPPORTUNITY_DIMENSIONS]);
  });

  it('renormalizes over exactly the available weights and keeps coverage at 60% scored', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-5',
      dimensions: { demand: 90, growth: 40, competition: 60 },
      evidenceConfidence: 0.8,
      evidenceIds: ['e1'],
    });
    expect(score.coverage).toBeCloseTo(0.6, 6);
    expect(score.status).toBe('scored');
    expect(score.totalScore).toBeCloseTo(
      (90 * 0.25 + 40 * 0.15 + 60 * 0.2) / (0.25 + 0.15 + 0.2),
      6,
    );
  });

  it('flags low confidence only below 0.5', () => {
    const base = {
      opportunityId: 'opp-6',
      dimensions: {
        demand: 70,
        growth: 70,
        competition: 70,
        profitability: 70,
        entryFeasibility: 70,
      },
      evidenceIds: ['e1'],
    };

    expect(scoreOpportunity({ ...base, evidenceConfidence: 0.49 }).status).toBe('low_confidence');
    expect(scoreOpportunity({ ...base, evidenceConfidence: 0.5 }).status).toBe('scored');
  });

  it('prefers insufficient_data over low_confidence when both apply', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-7',
      dimensions: { demand: 90 },
      evidenceConfidence: 0.1,
      evidenceIds: [],
    });
    expect(score.status).toBe('insufficient_data');
  });

  it('clamps dimension scores to 0..100 and never emits NaN', () => {
    const score = scoreOpportunity({
      opportunityId: 'opp-8',
      dimensions: {
        demand: 150,
        growth: -20,
        competition: Number.NaN,
        profitability: Number.POSITIVE_INFINITY,
        entryFeasibility: 55,
      },
      evidenceConfidence: 2,
      evidenceIds: ['e1'],
    });
    expect(score.dimensions).toEqual({ demand: 100, growth: 0, entryFeasibility: 55 });
    expect(score.missingData).toEqual(['competition', 'profitability']);
    expect(score.coverage).toBeCloseTo(0.55, 6);
    expect(score.evidenceConfidence).toBe(1);
    expect(Number.isFinite(score.totalScore ?? Number.NaN)).toBe(true);
    expect(score.totalScore).toBeCloseTo((100 * 0.25 + 0 * 0.15 + 55 * 0.15) / 0.55, 6);
  });

  it('clamps a negative or non-finite evidence confidence to 0', () => {
    const dimensions = {
      demand: 50,
      growth: 50,
      competition: 50,
      profitability: 50,
      entryFeasibility: 50,
    };
    expect(
      scoreOpportunity({
        opportunityId: 'opp-9',
        dimensions,
        evidenceConfidence: -1,
        evidenceIds: ['e1'],
      }).evidenceConfidence,
    ).toBe(0);
    expect(
      scoreOpportunity({
        opportunityId: 'opp-10',
        dimensions,
        evidenceConfidence: Number.NaN,
        evidenceIds: ['e1'],
      }).evidenceConfidence,
    ).toBe(0);
  });
});

describe('handleMissingDimensions', () => {
  it('reports available and missing dimensions with weight coverage', () => {
    const result = handleMissingDimensions({
      demand: 90,
      growth: undefined,
      competition: 70,
      profitability: 80,
      entryFeasibility: undefined,
    });
    expect(result.availableDimensions).toEqual(['demand', 'competition', 'profitability']);
    expect(result.missingDimensions).toEqual(['growth', 'entryFeasibility']);
    expect(result.availableWeight).toBeCloseTo(0.7, 6);
    expect(result.totalWeight).toBeCloseTo(1, 10);
    expect(result.coverage).toBeCloseTo(0.7, 6);
    expect(result.totalScore).toBeCloseTo((90 * 0.25 + 70 * 0.2 + 80 * 0.25) / 0.7, 6);
  });

  it('returns no score when no dimensions are available', () => {
    const result = handleMissingDimensions({});
    expect(result.totalScore).toBeUndefined();
    expect(result.coverage).toBe(0);
    expect(result.availableDimensions).toEqual([]);
    expect(result.missingDimensions).toEqual([...OPPORTUNITY_DIMENSIONS]);
  });
});
