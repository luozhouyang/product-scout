import { describe, expect, it } from 'vitest';

import { canonicalizeUrl } from './url.ts';

describe('canonicalizeUrl', () => {
  it('removes tracking parameters and the hash', () => {
    const url = canonicalizeUrl(
      'https://www.example.com/products/42?utm_source=newsletter&utm_medium=email&gclid=abc&fbclid=def&color=red#reviews',
    );

    expect(url).toBe('https://www.example.com/products/42?color=red');
  });

  it('keeps business query parameters', () => {
    expect(canonicalizeUrl('https://example.com/search?q=desk+lamp&page=2')).toBe(
      'https://example.com/search?q=desk+lamp&page=2',
    );
  });

  it('returns the original string for an invalid URL', () => {
    expect(canonicalizeUrl('not a url')).toBe('not a url');
  });
});
