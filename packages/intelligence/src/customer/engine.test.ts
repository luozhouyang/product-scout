import { describe, expect, it } from 'vitest';

import { analyzeCustomerSegments, analyzeCustomerSegmentsDetailed } from './engine.ts';
import type { CustomerAnalysisInput } from './engine.ts';

function input(overrides: Partial<CustomerAnalysisInput> = {}): CustomerAnalysisInput {
  return {
    countrySignals: [],
    reviewThemes: [],
    keywordSignals: [],
    evidenceIds: [],
    ...overrides,
  };
}

describe('analyzeCustomerSegments', () => {
  it('does not infer age or income without evidence', () => {
    const segments = analyzeCustomerSegments({
      countrySignals: [],
      reviewThemes: [],
      keywordSignals: [],
      evidenceIds: [],
    });
    expect(segments).toEqual([]);
  });

  it('returns evidence-backed pain points from review themes', () => {
    const segments = analyzeCustomerSegments({
      countrySignals: [{ country: 'US', count: 12, evidenceIds: ['e1'] }],
      reviewThemes: [
        { theme: 'thin material', sentiment: 'negative', count: 8, evidenceIds: ['e2'] },
      ],
      keywordSignals: [],
      evidenceIds: ['e1', 'e2'],
    });
    expect(segments[0]?.painPoints).toContain('thin material');
    expect(segments[0]?.evidenceIds).toEqual(expect.arrayContaining(['e1', 'e2']));
    expect(segments[0]).not.toHaveProperty('ageRange');
    expect(segments[0]).not.toHaveProperty('incomeRange');
  });

  it('ignores country signals that have no evidence', () => {
    const segments = analyzeCustomerSegments(
      input({ countrySignals: [{ country: 'US', count: 40, evidenceIds: [] }] }),
    );
    expect(segments).toEqual([]);
  });

  it('keeps price sensitivity unknown without price evidence', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        countrySignals: [{ country: 'DE', count: 5, evidenceIds: ['e1'] }],
        evidenceIds: ['e1'],
      }),
    );
    expect(segment?.priceSensitivity).toBe('unknown');
  });

  it('derives price sensitivity only from evidence-backed price signals', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        priceSignals: [
          { priceSensitivity: 'high', count: 9, evidenceIds: ['e1'] },
          { priceSensitivity: 'low', count: 1, evidenceIds: ['e2'] },
        ],
        evidenceIds: ['e1', 'e2'],
      }),
    );
    expect(segment?.priceSensitivity).toBe('high');
  });

  it('does not turn generic keyword signals into scenarios or motivations', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        keywordSignals: [{ keyword: 'wall art', count: 6, evidenceIds: ['e1'] }],
        evidenceIds: ['e1'],
      }),
    );
    expect(segment?.interests).toContain('wall art');
    expect(segment?.purchaseScenarios).toEqual([]);
    expect(segment?.purchaseMotivations).toEqual([]);
  });

  it('maps keyword intents to the matching customer fields', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        keywordSignals: [
          { keyword: 'housewarming gift', count: 4, evidenceIds: ['e1'], kind: 'scenario' },
          { keyword: 'support small makers', count: 3, evidenceIds: ['e2'], kind: 'motivation' },
          { keyword: 'fades quickly', count: 2, evidenceIds: ['e3'], kind: 'pain_point' },
        ],
        evidenceIds: ['e1', 'e2', 'e3'],
      }),
    );
    expect(segment?.purchaseScenarios).toContain('housewarming gift');
    expect(segment?.purchaseMotivations).toContain('support small makers');
    expect(segment?.painPoints).toContain('fades quickly');
  });

  it('deduplicates evidence ids and reports a bounded confidence', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        countrySignals: [{ country: 'US', count: 10, evidenceIds: ['e1', 'e1'] }],
        reviewThemes: [
          { theme: 'thin material', sentiment: 'negative', count: 3, evidenceIds: ['e1', 'e2'] },
        ],
        evidenceIds: ['e1', 'e2'],
      }),
    );
    expect(segment?.evidenceIds).toEqual(['e1', 'e2']);
    expect(segment?.confidence).toBeGreaterThan(0);
    expect(segment?.confidence).toBeLessThanOrEqual(1);
    expect(segment?.id).toMatch(/^customer-segment-[0-9a-f]+$/);
  });

  it('warns instead of inferring when country evidence is missing', () => {
    const { warnings } = analyzeCustomerSegmentsDetailed(
      input({
        countrySignals: [{ country: 'US', count: 20, evidenceIds: [] }],
        reviewThemes: [
          { theme: 'thin material', sentiment: 'negative', count: 3, evidenceIds: ['e1'] },
        ],
        evidenceIds: ['e1'],
      }),
    );
    expect(warnings.map((warning) => warning.code)).toContain('country-signals-without-evidence');
  });
});
