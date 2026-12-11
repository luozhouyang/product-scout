import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDatabase } from '../client.ts';
import { ListingRepository } from './listing-repository.ts';

let handle: ReturnType<typeof createDatabase>;
let repository: ListingRepository;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
  repository = new ListingRepository(handle.db);
});

afterEach(() => {
  handle.close();
});

function seed(input: {
  id: string;
  platformId?: string;
  externalId?: string;
  title: string;
  lastSeenAt: string;
}): void {
  repository.upsert({
    id: input.id,
    platformId: input.platformId ?? 'etsy',
    externalId: input.externalId ?? `ext-${input.id}`,
    url: `https://www.etsy.com/listing/${input.externalId ?? input.id}`,
    title: input.title,
    price: 12.5,
    currency: 'USD',
    imageUrls: [],
    attributes: {},
    firstSeenAt: '2026-12-01T00:00:00.000Z',
    lastSeenAt: input.lastSeenAt,
  });
}

describe('ListingRepository.listPage', () => {
  it('returns newest listings first with a filtered total', () => {
    seed({ id: 'l1', title: 'Linen tote', lastSeenAt: '2026-12-03T00:00:00.000Z' });
    seed({ id: 'l2', title: 'Cotton scarf', lastSeenAt: '2026-12-05T00:00:00.000Z' });
    seed({
      id: 't1',
      platformId: 'temu',
      title: 'Temu mug',
      lastSeenAt: '2026-12-04T00:00:00.000Z',
    });

    const page = repository.listPage({ limit: 2, offset: 0 });

    expect(page.total).toBe(3);
    expect(page.items.map((listing) => listing.id)).toEqual(['l2', 't1']);

    const second = repository.listPage({ limit: 2, offset: 2 });
    expect(second.total).toBe(3);
    expect(second.items.map((listing) => listing.id)).toEqual(['l1']);
  });

  it('filters by platform without affecting the total of other platforms', () => {
    seed({ id: 'l1', title: 'Linen tote', lastSeenAt: '2026-12-03T00:00:00.000Z' });
    seed({
      id: 't1',
      platformId: 'temu',
      title: 'Temu mug',
      lastSeenAt: '2026-12-04T00:00:00.000Z',
    });

    expect(repository.listPage({ platformId: 'temu', limit: 10, offset: 0 })).toMatchObject({
      total: 1,
      items: [{ id: 't1' }],
    });
    expect(repository.listPage({ platformId: 'etsy', limit: 10, offset: 0 })).toMatchObject({
      total: 1,
      items: [{ id: 'l1' }],
    });
  });

  it('matches a title substring and treats LIKE wildcards literally', () => {
    seed({ id: 'l1', title: '100% Cotton Tote', lastSeenAt: '2026-12-03T00:00:00.000Z' });
    seed({ id: 'l2', title: '100 Linen Pants', lastSeenAt: '2026-12-02T00:00:00.000Z' });
    seed({ id: 'l3', title: 'Cotton Everyday Bag', lastSeenAt: '2026-12-01T00:00:00.000Z' });

    expect(repository.listPage({ query: 'Cotton', limit: 10, offset: 0 })).toMatchObject({
      total: 2,
      items: [{ id: 'l1' }, { id: 'l3' }],
    });
    expect(repository.listPage({ query: '100%', limit: 10, offset: 0 })).toMatchObject({
      total: 1,
      items: [{ id: 'l1' }],
    });
    expect(repository.listPage({ query: '%', limit: 10, offset: 0 })).toMatchObject({
      total: 1,
      items: [{ id: 'l1' }],
    });
  });

  it('returns an empty page when nothing matches', () => {
    seed({ id: 'l1', title: 'Linen tote', lastSeenAt: '2026-12-03T00:00:00.000Z' });

    expect(repository.listPage({ query: 'ceramic', limit: 10, offset: 0 })).toEqual({
      items: [],
      total: 0,
    });
  });
});
