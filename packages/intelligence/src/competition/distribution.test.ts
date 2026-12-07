import { describe, expect, it } from 'vitest';

import { priceDistribution } from './distribution.ts';

describe('priceDistribution', () => {
  it('returns an empty distribution without NaN for an empty input', () => {
    const distribution = priceDistribution([]);

    expect(distribution.values).toEqual([]);
    expect(distribution.count).toBe(0);
    expect(distribution.min).toBeUndefined();
    expect(distribution.max).toBeUndefined();
    expect(distribution.p25).toBeUndefined();
    expect(distribution.median).toBeUndefined();
    expect(distribution.p75).toBeUndefined();
    expect(distribution.currency).toBeUndefined();
  });

  it('computes min, max and interpolated quartiles', () => {
    const distribution = priceDistribution([30, 10, 40, 20]);

    expect(distribution.values).toEqual([10, 20, 30, 40]);
    expect(distribution.count).toBe(4);
    expect(distribution.min).toBe(10);
    expect(distribution.max).toBe(40);
    expect(distribution.p25).toBe(17.5);
    expect(distribution.median).toBe(25);
    expect(distribution.p75).toBe(32.5);
  });

  it('collapses a single value onto every percentile', () => {
    const distribution = priceDistribution([19.99]);

    expect(distribution.min).toBe(19.99);
    expect(distribution.max).toBe(19.99);
    expect(distribution.p25).toBe(19.99);
    expect(distribution.median).toBe(19.99);
    expect(distribution.p75).toBe(19.99);
  });

  it('ignores non-finite values instead of producing NaN', () => {
    const distribution = priceDistribution([30, Number.NaN, 10, Number.POSITIVE_INFINITY, 20]);

    expect(distribution.values).toEqual([10, 20, 30]);
    expect(distribution.median).toBe(20);
  });

  it('drops negative prices as data errors but keeps zero', () => {
    const distribution = priceDistribution([-10, 0, 20]);

    expect(distribution.values).toEqual([0, 20]);
    expect(distribution.min).toBe(0);
    expect(distribution.median).toBe(10);
  });

  it('handles an odd count using the exact middle value', () => {
    const distribution = priceDistribution([5, 1, 3]);

    expect(distribution.median).toBe(3);
    expect(distribution.p25).toBe(2);
    expect(distribution.p75).toBe(4);
  });

  it('does not mutate the input array', () => {
    const input = [30, 10, 20];

    priceDistribution(input);

    expect(input).toEqual([30, 10, 20]);
  });
});
