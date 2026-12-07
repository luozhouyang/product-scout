import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDatabase } from '../client.ts';
import { SellerRepository } from './seller-repository.ts';

let handle: ReturnType<typeof createDatabase>;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
});

afterEach(() => {
  handle.close();
});

describe('SellerRepository', () => {
  it('deduplicates sellers by platform and external id while keeping the surrogate id', () => {
    const sellers = new SellerRepository(handle.db);

    const first = sellers.upsert({
      id: 'seller-1',
      platform: 'etsy',
      externalId: 'etsy-shop-1001',
      name: 'Botanical Studio',
      country: 'US',
      shopUrl: 'https://www.etsy.com/shop/BotanicalStudio',
      metadata: { source: 'fixture' },
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    const second = sellers.upsert({
      id: 'seller-2',
      platform: 'etsy',
      externalId: 'etsy-shop-1001',
      name: 'Botanical Studio Renamed',
      updatedAt: '2026-12-07T00:00:00.000Z',
    });

    expect(second.id).toBe(first.id);
    expect(sellers.findByPlatformExternalId('etsy', 'etsy-shop-1001')).toMatchObject({
      id: 'seller-1',
      name: 'Botanical Studio Renamed',
      country: 'US',
      metadata: { source: 'fixture' },
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
    });
    expect(sellers.list()).toHaveLength(1);
  });

  it('refuses to collapse sellers without a platform-scoped identity', () => {
    const sellers = new SellerRepository(handle.db);

    expect(() => sellers.upsert({ platform: '', externalId: 'shop-1', name: 'Nameless' })).toThrow(
      /platform/,
    );
    expect(() => sellers.upsert({ platform: 'etsy', externalId: '   ', name: 'Nameless' })).toThrow(
      /externalId/,
    );
    expect(sellers.list()).toHaveLength(0);
  });

  it('appends seller observation history and is idempotent per second', () => {
    const sellers = new SellerRepository(handle.db);
    sellers.upsert({ id: 'seller-1', platform: 'etsy', externalId: 'shop-1', name: 'Studio' });

    const first = sellers.observe({
      sellerId: 'seller-1',
      observedAt: '2026-12-06T00:00:00.100Z',
      listingCount: 10,
      totalReviewCount: 200,
      averageRating: 4.5,
      sourceId: 'etsy',
    });
    const replay = sellers.observe({
      sellerId: 'seller-1',
      observedAt: '2026-12-06T00:00:00.900Z',
      listingCount: 99,
      totalReviewCount: 999,
      averageRating: 1,
      sourceId: 'etsy',
    });
    const later = sellers.observe({
      sellerId: 'seller-1',
      observedAt: '2026-12-07T00:00:00.000Z',
      listingCount: 12,
      totalReviewCount: 240,
      averageRating: 4.6,
      sourceId: 'etsy',
    });

    expect(replay.id).toBe(first.id);
    expect(sellers.listObservations('seller-1')).toEqual([
      expect.objectContaining({ observedAt: '2026-12-06T00:00:00.000Z', listingCount: 10 }),
      expect.objectContaining({ observedAt: '2026-12-07T00:00:00.000Z', listingCount: 12 }),
    ]);
    expect(later.id).not.toBe(first.id);
  });
});
