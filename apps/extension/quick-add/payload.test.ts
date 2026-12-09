import { describe, expect, it } from 'vitest';

import { buildQuickCollectPayload, selectCardRecord } from './payload.ts';

const CARD = {
  platform: 'etsy',
  externalId: '123',
  title: 'Wall art',
  url: 'https://www.etsy.com/listing/123/wall-art',
  images: [],
};
const OTHER = { ...CARD, externalId: '999', url: 'https://www.etsy.com/listing/999' };

describe('selectCardRecord', () => {
  it('selects by parsed listing id, ignoring slug and query', () => {
    expect(selectCardRecord([OTHER, CARD], '123')).toEqual(CARD);
  });

  it('returns undefined when no card matches', () => {
    expect(selectCardRecord([OTHER], '123')).toBeUndefined();
  });

  it('ignores records without a parseable listing url', () => {
    expect(
      selectCardRecord([null, { url: 'https://example.com/listing/123' }, CARD], '123'),
    ).toEqual(CARD);
  });
});

describe('buildQuickCollectPayload', () => {
  it('builds and validates a detail payload', () => {
    const payload = buildQuickCollectPayload({
      quickId: 'quick:9f4c1a2b-3d4e-4f50-8a9b-0c1d2e3f4a5b',
      target: { platform: 'etsy', url: 'https://www.etsy.com/listing/123', externalId: '123' },
      action: 'listing_detail',
      targetKind: 'listing',
      pageUrl: 'https://www.etsy.com/listing/123?utm_source=share',
      records: [CARD],
      extractedAt: '2026-12-09T00:00:00.000Z',
      warnings: [],
      completeness: 0.9,
      title: 'Wall art',
    });

    expect(payload.records).toHaveLength(1);
    expect(payload.pageUrl).toBe('https://www.etsy.com/listing/123');
  });

  it('rejects a card record for a different listing', () => {
    expect(() =>
      buildQuickCollectPayload({
        quickId: 'quick:9f4c1a2b-3d4e-4f50-8a9b-0c1d2e3f4a5b',
        target: { platform: 'etsy', url: 'https://www.etsy.com/listing/123', externalId: '123' },
        action: 'search',
        targetKind: 'card',
        pageUrl: 'https://www.etsy.com/search?q=x',
        records: [OTHER],
        extractedAt: '2026-12-09T00:00:00.000Z',
        warnings: [],
        completeness: 0.5,
      }),
    ).toThrow();
  });
});
