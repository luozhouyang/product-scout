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

  it('does not inflate ambiguous three-decimal amounts', () => {
    expect(parsePrice('$19.999')).toEqual({ amount: 19.999, currency: 'USD' });
    expect(parsePrice('$99.999')).toEqual({ amount: 99.999, currency: 'USD' });
    expect(parsePrice('1.234', 'usd')).toEqual({ amount: 1.234, currency: 'USD' });
    // For EUR the dot is a thousands separator, so the same text is 1234.
    expect(parsePrice('1.234', 'eur')).toEqual({ amount: 1234, currency: 'EUR' });
  });

  it('still recognises proven thousands grouping', () => {
    expect(parsePrice('$1,234')).toEqual({ amount: 1234, currency: 'USD' });
    expect(parsePrice('$1.234.567')).toEqual({ amount: 1234567, currency: 'USD' });
    expect(parsePrice('1.234.567', 'usd')).toEqual({ amount: 1234567, currency: 'USD' });
    expect(parsePrice('¥1.200')).toEqual({ amount: 1200, currency: 'JPY' });
  });

  it('rejects negative and malformed amounts', () => {
    expect(parsePrice('$-5.00')).toBeUndefined();
    expect(parsePrice('')).toBeUndefined();
  });
});
