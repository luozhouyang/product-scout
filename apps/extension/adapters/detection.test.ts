import { describe, expect, it } from 'vitest';

import { adapterRegistry } from './base/registry';
import { detectEtsyPageType } from './etsy/index';
import { detectTemuPageType } from './temu/index';

describe('adapter page detection', () => {
  it('classifies Etsy pages and ignores lookalike hosts', () => {
    expect(detectEtsyPageType('https://www.etsy.com/search?q=mug')).toBe('search');
    expect(detectEtsyPageType('https://www.etsy.com/listing/123/mug')).toBe('listing');
    expect(detectEtsyPageType('https://www.etsy.com/shop/SomeShop')).toBe('seller');
    expect(detectEtsyPageType('https://www.etsy.com/listing/123/mug/reviews')).toBe('reviews');
    expect(detectEtsyPageType('https://etsy.com/listing/123/mug')).toBe('unknown');
    expect(detectEtsyPageType('https://evil-etsy.com/search')).toBe('unknown');
  });

  it('classifies Temu pages and rejects suffix lookalikes', () => {
    expect(detectTemuPageType('https://www.temu.com/search_result.html?search_key=mug')).toBe(
      'search',
    );
    expect(detectTemuPageType('https://www.temu.com/goods/123.html')).toBe('listing');
    expect(detectTemuPageType('https://www.temu.com/store/123.html')).toBe('seller');
    expect(detectTemuPageType('https://www.temu.com/reviews/123.html')).toBe('reviews');
    expect(detectTemuPageType('https://eviltemu.com/goods/1.html')).toBe('unknown');
    expect(detectTemuPageType('https://not-temu.com/search')).toBe('unknown');
  });

  it('registers both built-in adapters', () => {
    expect(adapterRegistry.get('etsy')?.platform).toBe('etsy');
    expect(adapterRegistry.get('temu')?.platform).toBe('temu');
    expect(adapterRegistry.list()).toHaveLength(2);
  });
});
