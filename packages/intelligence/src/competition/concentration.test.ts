import { describe, expect, it } from 'vitest';

import { computeHhi, computeHhiBreakdown } from './concentration.ts';

describe('computeHhi', () => {
  it('returns 10000 for a monopoly', () => {
    expect(computeHhi([1])).toBe(10000);
  });

  it('returns 2500 for four equal players', () => {
    expect(computeHhi([0.25, 0.25, 0.25, 0.25])).toBe(2500);
  });

  it('rejects negative shares', () => {
    expect(() => computeHhi([0.5, -0.1])).toThrow('shares');
  });

  it('returns 0 for an empty or all-zero market without NaN', () => {
    expect(computeHhi([])).toBe(0);
    expect(computeHhi([0, 0, 0])).toBe(0);
    expect(Number.isNaN(computeHhi([0, 0]))).toBe(false);
  });

  it('rejects non-finite shares', () => {
    expect(() => computeHhi([0.5, Number.NaN])).toThrow('shares');
    expect(() => computeHhi([0.5, Number.POSITIVE_INFINITY])).toThrow('shares');
  });

  it('normalizes shares that do not sum to 1 and keeps the score bounded', () => {
    expect(computeHhi([1, 1])).toBe(5000);
    expect(computeHhi([2, 2, 2, 2])).toBe(2500);
    expect(computeHhi([0.5])).toBe(10000);
  });

  it('is never above 10000 for non-negative shares', () => {
    expect(computeHhi([1, 1, 1, 1, 1, 1, 1])).toBeLessThanOrEqual(10000);
    expect(computeHhi([0.9, 0.9, 0.9])).toBeLessThanOrEqual(10000);
  });
});

describe('computeHhiBreakdown', () => {
  it('does not flag shares that already sum to 1', () => {
    const breakdown = computeHhiBreakdown([0.5, 0.5]);

    expect(breakdown.hhi).toBe(5000);
    expect(breakdown.normalized).toBe(false);
    expect(breakdown.warnings).toEqual([]);
    expect(breakdown.shares).toEqual([0.5, 0.5]);
  });

  it('reports normalization as a warning', () => {
    const breakdown = computeHhiBreakdown([3, 1]);

    expect(breakdown.normalized).toBe(true);
    expect(breakdown.shares).toEqual([0.75, 0.25]);
    expect(breakdown.hhi).toBe(6250);
    expect(breakdown.warnings).toHaveLength(1);
    expect(breakdown.warnings[0]).toContain('shares');
  });

  it('warns when there is no observable volume', () => {
    const breakdown = computeHhiBreakdown([0, 0]);

    expect(breakdown.hhi).toBe(0);
    expect(breakdown.normalized).toBe(false);
    expect(breakdown.warnings.some((warning) => warning.includes('shares'))).toBe(true);
  });

  it('tolerates tiny floating point drift around 1', () => {
    const breakdown = computeHhiBreakdown([0.1, 0.2, 0.3, 0.4]);

    expect(breakdown.normalized).toBe(false);
    expect(breakdown.warnings).toEqual([]);
  });
});
