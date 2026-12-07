import { describe, expect, it } from 'vitest';

import { parsePrice } from './normalization/price-parser.ts';

describe('parsePrice', () => {
  it.each([
    ['$19.99', { amount: 19.99, currency: 'USD' }],
    ['US$1,234.56', { amount: 1234.56, currency: 'USD' }],
    ['1.234,56 €', { amount: 1234.56, currency: 'EUR' }],
    ['£12.00', { amount: 12, currency: 'GBP' }],
    ['¥1,200', { amount: 1200, currency: 'JPY' }],
  ])('parses %s', (raw, expected) => {
    expect(parsePrice(raw)).toEqual(expected);
  });

  it('returns undefined for non-price text', () => {
    expect(parsePrice('Free shipping')).toBeUndefined();
  });

  it('uses the currency hint for bare amounts', () => {
    expect(parsePrice('19.99', 'eur')).toEqual({ amount: 19.99, currency: 'EUR' });
  });

  it('rejects negative and malformed amounts', () => {
    expect(parsePrice('$-5.00')).toBeUndefined();
    expect(parsePrice('')).toBeUndefined();
  });
});
