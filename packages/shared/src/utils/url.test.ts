import { describe, expect, it } from 'vitest';

import { canonicalizeUrl } from './url.ts';

describe('canonicalizeUrl', () => {
  it('removes tracking parameters and the hash', () => {
    const url = canonicalizeUrl(
      'https://www.example.com/products/42?utm_source=newsletter&utm_medium=email&gclid=abc&fbclid=def&color=red#reviews',
    );

    expect(url).toBe('https://www.example.com/products/42?color=red');
  });

  it('removes tracking parameters case-insensitively and every repeat', () => {
    expect(
      canonicalizeUrl(
        'https://example.com/p?UTM_Source=a&utm_source=b&gclid=1&fbclid=2&tag=x&tag=y',
      ),
    ).toBe('https://example.com/p?tag=x&tag=y');
  });

  it('drops the query separator when only tracking parameters remain', () => {
    expect(canonicalizeUrl('https://example.com/p?utm_source=x')).toBe('https://example.com/p');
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
