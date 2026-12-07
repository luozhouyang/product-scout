import { describe, expect, it } from 'vitest';

import { analyzeCustomerSegments, analyzeCustomerSegmentsDetailed } from './engine.ts';
import type { CustomerAnalysisInput } from './engine.ts';
import { extractReviewThemes } from './themes.ts';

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

  it('ignores review themes that have no evidence', () => {
    const segments = analyzeCustomerSegments(
      input({
        reviewThemes: [
          { theme: 'thin material', sentiment: 'negative', count: 3, evidenceIds: [] },
        ],
      }),
    );
    expect(segments).toEqual([]);
  });

  it('rejects placeholder countries instead of emitting them', () => {
    const { segments, warnings } = analyzeCustomerSegmentsDetailed(
      input({
        countrySignals: [
          { country: 'Global', count: 50, evidenceIds: ['e1'] },
          { country: 'N/A', count: 20, evidenceIds: ['e2'] },
        ],
      }),
    );
    expect(segments).toEqual([]);
    expect(warnings.map((warning) => warning.code)).toContain('country-signals-malformed');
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

  it('leaves price sensitivity unknown and warns on an equal-weight tie', () => {
    const { segments, warnings } = analyzeCustomerSegmentsDetailed(
      input({
        countrySignals: [{ country: 'US', count: 5, evidenceIds: ['e3'] }],
        priceSignals: [
          { priceSensitivity: 'high', count: 4, evidenceIds: ['e1'] },
          { priceSensitivity: 'low', count: 4, evidenceIds: ['e2'] },
        ],
      }),
    );
    expect(segments[0]?.priceSensitivity).toBe('unknown');
    expect(warnings.map((warning) => warning.code)).toContain('price-signals-inconclusive');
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

  it('claims neither interests nor pain points for neutral or mixed themes', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        reviewThemes: [
          { theme: 'gift wrapping', sentiment: 'neutral', count: 4, evidenceIds: ['e1'] },
          { theme: 'color accuracy', sentiment: 'mixed', count: 3, evidenceIds: ['e2'] },
        ],
      }),
    );
    expect(segment).toBeUndefined();
  });

  it('emits zero items when maxItems is zero', () => {
    const [segment] = analyzeCustomerSegments(
      input({
        countrySignals: [{ country: 'US', count: 5, evidenceIds: ['e1'] }],
        reviewThemes: [
          { theme: 'thin material', sentiment: 'negative', count: 3, evidenceIds: ['e2'] },
        ],
        keywordSignals: [{ keyword: 'wall art', count: 6, evidenceIds: ['e3'] }],
        maxItems: 0,
      }),
    );
    expect(segment?.interests).toEqual([]);
    expect(segment?.purchaseScenarios).toEqual([]);
    expect(segment?.purchaseMotivations).toEqual([]);
    expect(segment?.painPoints).toEqual([]);
  });

  it('does not let non-contributing signals inflate confidence or evidence', () => {
    const neutralThemes = Array.from({ length: 20 }, (_, index) => ({
      theme: `neutral theme ${index}`,
      sentiment: 'neutral' as const,
      count: 5,
      evidenceIds: [`n${index}`],
    }));

    const [segment] = analyzeCustomerSegments(
      input({
        countrySignals: [{ country: 'US', count: 12, evidenceIds: ['e1'] }],
        reviewThemes: neutralThemes,
      }),
    );

    expect(segment?.interests).toEqual([]);
    expect(segment?.painPoints).toEqual([]);
    expect(segment?.evidenceIds).toEqual(['e1']);
    expect(segment?.confidence).toBeLessThan(0.2);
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
    expect(segment?.confidence).toBeLessThan(1);
    expect(segment?.id).toMatch(/^customer-segment-[0-9a-f]+$/);
  });

  it('uses a neutral name when no reviews back the segment', () => {
    const [priceOnly] = analyzeCustomerSegments(
      input({ priceSignals: [{ priceSensitivity: 'high', count: 5, evidenceIds: ['e1'] }] }),
    );
    expect(priceOnly?.name).toBe('Evidence-backed customer segment');

    const [reviewBacked] = analyzeCustomerSegments(
      input({
        reviewThemes: [
          { theme: 'thin material', sentiment: 'negative', count: 3, evidenceIds: ['e2'] },
        ],
      }),
    );
    expect(reviewBacked?.name).toBe('Review-driven customer segment');
  });

  it('does not turn a negated complaint into a positive interest', () => {
    const reviewThemes = extractReviewThemes(
      [
        { id: 'r1', evidenceId: 'e1', content: 'not great fabric quality' },
        { id: 'r2', evidenceId: 'e2', content: 'not great fabric quality at all' },
      ],
      { minCount: 2 },
    );

    const [segment] = analyzeCustomerSegments(input({ reviewThemes }));
    expect(segment?.interests).not.toContain('fabric quality');
    expect(segment?.painPoints).toContain('fabric quality');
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

  it('splits malformed country signals from unsourced ones', () => {
    const { warnings } = analyzeCustomerSegmentsDetailed(
      input({
        countrySignals: [
          { country: 'Global', count: 5, evidenceIds: ['e1'] },
          { country: 'US', count: 0, evidenceIds: ['e2'] },
          { country: 'DE', count: 5, evidenceIds: [] },
        ],
      }),
    );
    const codes = warnings.map((warning) => warning.code);
    expect(codes).toContain('country-signals-malformed');
    expect(codes).toContain('country-signals-without-evidence');
  });

  it('is deterministic', () => {
    const args = input({
      countrySignals: [{ country: 'US', count: 12, evidenceIds: ['e1'] }],
      reviewThemes: [
        { theme: 'thin material', sentiment: 'negative', count: 3, evidenceIds: ['e2'] },
        { theme: 'gift ready', sentiment: 'positive', count: 2, evidenceIds: ['e3'] },
      ],
      keywordSignals: [{ keyword: 'wall art', count: 6, evidenceIds: ['e4'] }],
      priceSignals: [{ priceSensitivity: 'medium', count: 4, evidenceIds: ['e5'] }],
    });

    expect(analyzeCustomerSegments(args)).toEqual(analyzeCustomerSegments(args));
  });
});
