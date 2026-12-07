import { describe, expect, it } from 'vitest';

import { fromMinorUnits, roundCurrency, toMinorUnits } from './money.ts';

describe('money', () => {
  it('converts to minor units without floating drift', () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(fromMinorUnits(1999)).toBe(19.99);
  });

  it('rounds half away from zero at 2 decimals', () => {
    expect(roundCurrency(1.005)).toBe(1.01);
    expect(roundCurrency(-1.005)).toBe(-1.01);
  });
});
