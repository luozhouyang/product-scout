import { describe, expect, it } from 'vitest';

import { resolveQuickTarget } from './target.ts';

const NOW = 1_000_000;
const CARD = 'https://www.etsy.com/listing/123/wall-art?ref=share';

describe('resolveQuickTarget', () => {
  it('prefers a valid link URL', () => {
    expect(
      resolveQuickTarget({
        linkUrl: CARD,
        documentUrl: 'https://www.etsy.com/search?q=x',
        now: NOW,
      }),
    ).toEqual({ platform: 'etsy', url: 'https://www.etsy.com/listing/123', externalId: '123' });
  });

  it('falls back to a fresh cached target', () => {
    expect(
      resolveQuickTarget({
        linkUrl: 'https://www.etsy.com/shop/foo',
        cached: { url: CARD, capturedAt: NOW - 1_000 },
        documentUrl: 'https://www.etsy.com/search?q=x',
        now: NOW,
      }),
    ).toMatchObject({ externalId: '123' });
  });

  it('honours the freshness window and the maxAgeMs override', () => {
    const stale = { url: CARD, capturedAt: NOW - 60_001 };
    expect(
      resolveQuickTarget({
        cached: stale,
        documentUrl: 'https://www.etsy.com/search?q=x',
        now: NOW,
      }),
    ).toBeUndefined();
    expect(
      resolveQuickTarget({
        cached: stale,
        documentUrl: 'https://www.etsy.com/search?q=x',
        now: NOW,
        maxAgeMs: 120_000,
      }),
    ).toMatchObject({ externalId: '123' });
  });

  it('falls back to the document when it is a listing page', () => {
    expect(resolveQuickTarget({ documentUrl: CARD, now: NOW })).toMatchObject({
      externalId: '123',
    });
  });

  it.each([
    [
      {
        linkUrl: 'https://www.etsy.com/shop/foo',
        documentUrl: 'https://www.etsy.com/search?q=x',
        now: NOW,
      },
      undefined,
    ],
    [
      {
        cached: { url: CARD, capturedAt: NOW - 120_000 },
        documentUrl: 'https://www.etsy.com/search?q=x',
        now: NOW,
      },
      undefined,
    ],
    [
      { linkUrl: 'javascript:alert(1)', documentUrl: 'https://www.etsy.com/search?q=x', now: NOW },
      undefined,
    ],
  ])('returns undefined for %o', (input, expected) => {
    expect(resolveQuickTarget(input)).toEqual(expected);
  });
});
