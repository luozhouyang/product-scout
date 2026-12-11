import { describe, expect, it, vi } from 'vitest';

import type { ListingRecord } from '@product-scout/database';

import { createListingsIpcHandlers, LISTINGS_PAGE_SIZE_MAX } from './listings.ts';

function record(overrides: Partial<ListingRecord> = {}): ListingRecord {
  return {
    id: 'listing-1',
    platformId: 'etsy',
    externalId: '123',
    url: 'https://www.etsy.com/listing/123',
    title: 'Wall art print',
    price: 19.5,
    currency: 'USD',
    imageUrls: ['https://img.example/1.jpg'],
    attributes: {},
    firstSeenAt: '2026-12-01T00:00:00.000Z',
    lastSeenAt: '2026-12-09T00:00:00.000Z',
    ...overrides,
  };
}

describe('listings.list', () => {
  it('projects a persisted row into the contract shape', async () => {
    const listPage = vi.fn(() => ({ items: [record()], total: 1 }));
    const handlers = createListingsIpcHandlers({ listings: { listPage } });

    await expect(handlers['listings.list']({})).resolves.toEqual({
      items: [
        {
          id: 'listing-1',
          platform: 'etsy',
          externalId: '123',
          url: 'https://www.etsy.com/listing/123',
          title: 'Wall art print',
          price: 19.5,
          currency: 'USD',
          imageUrls: ['https://img.example/1.jpg'],
          attributes: {},
          firstSeenAt: '2026-12-01T00:00:00.000Z',
          lastSeenAt: '2026-12-09T00:00:00.000Z',
        },
      ],
      total: 1,
    });
    expect(listPage).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  });

  it('forwards filters and clamps the page size', async () => {
    const listPage = vi.fn(() => ({ items: [], total: 0 }));
    const handlers = createListingsIpcHandlers({ listings: { listPage } });

    await handlers['listings.list']({
      platform: 'temu',
      query: 'mug',
      limit: 10_000,
      offset: 20,
    });

    expect(listPage).toHaveBeenCalledWith({
      platformId: 'temu',
      query: 'mug',
      limit: LISTINGS_PAGE_SIZE_MAX,
      offset: 20,
    });
  });
});
