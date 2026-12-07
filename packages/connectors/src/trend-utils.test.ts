import { describe, expect, it } from 'vitest';

import { compareCodeUnits, trendKeywordKey } from './trend-utils.ts';

describe('trendKeywordKey', () => {
  it('keeps non-Latin keywords distinct', () => {
    const wallArt = trendKeywordKey('墙画', 'US');
    const mural = trendKeywordKey('壁画', 'US');

    expect(wallArt).toBe('us:墙画');
    expect(mural).toBe('us:壁画');
    expect(wallArt).not.toBe(mural);
  });

  it('falls back to unknown only for empty slugs', () => {
    expect(trendKeywordKey('!!!', 'US')).toBe('us:unknown');
  });
});

describe('compareCodeUnits', () => {
  it('orders by code units (not host locale)', () => {
    expect(compareCodeUnits('a', 'b')).toBe(-1);
    expect(compareCodeUnits('b', 'a')).toBe(1);
    expect(compareCodeUnits('a', 'a')).toBe(0);
  });
});
