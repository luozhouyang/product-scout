import { describe, expect, it } from 'vitest';

import { CollectTaskPayloadSchema, MessageEnvelopeSchema, PlatformListingSchema } from './index.ts';

describe('contracts', () => {
  it('parses a valid collect task envelope', () => {
    const parsed = MessageEnvelopeSchema.parse({
      id: 'msg-1',
      version: '1',
      type: 'collect.task',
      timestamp: '2026-12-07T00:00:00.000Z',
      source: 'desktop',
      target: 'extension',
      payload: {
        taskId: 'task-1',
        platform: 'etsy',
        action: 'search',
        query: 'wall art',
        url: 'https://www.etsy.com/search?q=wall+art',
        maxItems: 24,
      },
    });

    expect(parsed.payload.platform).toBe('etsy');
  });

  it('rejects negative listing price', () => {
    expect(() =>
      PlatformListingSchema.parse({
        id: 'listing-1',
        platform: 'etsy',
        externalId: '123',
        url: 'https://www.etsy.com/listing/123',
        title: 'Print',
        price: -1,
        imageUrls: [],
        attributes: {},
        firstSeenAt: '2026-12-07T00:00:00.000Z',
        lastSeenAt: '2026-12-07T00:00:00.000Z',
      }),
    ).toThrow();
  });

  it('validates collect task platform and action', () => {
    expect(() =>
      CollectTaskPayloadSchema.parse({
        taskId: 'task-1',
        platform: 'amazon',
        action: 'search',
        url: 'https://example.com',
      }),
    ).toThrow();
  });
});
