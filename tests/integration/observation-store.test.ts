import { runDataPipeline, type PipelineDeps } from '@product-intelligence/data-engine';
import {
  EvidenceRepository,
  ListingRepository,
  MatchRepository,
  ObservationRepository,
  SellerRepository,
  type DatabaseHandle,
} from '@product-intelligence/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../fixtures/database/seed.ts';

const T1 = '2026-12-01T00:00:00.000Z';
const T2 = '2026-12-07T00:00:00.000Z';

interface Harness {
  deps: PipelineDeps;
  listings: ListingRepository;
  observations: ObservationRepository;
  sellers: SellerRepository;
  matches: MatchRepository;
}

let handle: DatabaseHandle;
let harness: Harness;

beforeEach(() => {
  handle = createTestDatabase();
  const listings = new ListingRepository(handle.db);
  const observations = new ObservationRepository(handle.db);
  const evidence = new EvidenceRepository(handle.db);
  const sellers = new SellerRepository(handle.db);
  const matches = new MatchRepository(handle.db);

  harness = {
    deps: {
      listings: {
        upsert: (input) => listings.upsert(input),
        findByPlatformExternalId: (platform, externalId) =>
          listings.findByPlatformExternalId(platform, externalId),
      },
      observations: {
        insert: (input) => observations.insert(input),
        insertOrIgnore: (input) => observations.insertOrIgnore(input),
      },
      evidence: { insertMany: (inputs) => evidence.insertMany(inputs) },
      sellers: {
        upsert: (input) => sellers.upsert(input),
        observe: (input) => sellers.observe(input),
      },
      matches: { insertMany: (inputs) => matches.insertMany(inputs) },
      sourceId: 'etsy',
      sourceType: 'marketplace',
    },
    listings,
    observations,
    sellers,
    matches,
  };
});

afterEach(() => {
  handle.close();
});

function rawItem(overrides: Record<string, unknown> = {}) {
  return {
    platform: 'etsy',
    externalId: 'etsy-listing-1001',
    title: 'Botanical Wall Art Print Set',
    url: 'https://www.etsy.com/listing/1001',
    price: 20,
    currency: 'USD',
    rating: 4.8,
    reviewCount: 120,
    seller: { externalId: 'etsy-shop-1001', name: 'Botanical Studio' },
    images: ['https://images.example.com/etsy/1001.jpg'],
    category: 'art-prints',
    attributes: { material: 'paper', color: 'green' },
    ...overrides,
  };
}

function run(items: unknown[], collectedAt: string, chunkId: string) {
  return runDataPipeline(
    {
      chunkId,
      collectedAt,
      items: items as never,
    },
    harness.deps,
  );
}

describe('observation store', () => {
  it('appends one observation per listing and second without overwriting history', async () => {
    const first = await run([rawItem({ price: 20 })], T1, 'chunk-1');
    const second = await run([rawItem({ price: 25 })], T2, 'chunk-2');
    const replay = await run([rawItem({ price: 30 })], T2, 'chunk-3');

    expect(first.counts.observations).toBe(1);
    expect(second.counts.observations).toBe(1);
    expect(replay.counts.observations).toBe(1);

    const listing = harness.listings.findByPlatformExternalId('etsy', 'etsy-listing-1001');
    expect(listing).toBeDefined();
    if (listing === undefined) {
      return;
    }

    const history = harness.observations.listByListing(listing.id);
    expect(history).toHaveLength(2);
    expect(history.map((entry) => entry.price)).toEqual([20, 25]);
    expect(history[0]?.observedAt).toBe(T1);
    expect(history[1]?.observedAt).toBe(T2);
    expect(history[0]?.reviewCount).toBe(120);
    expect(history[0]?.rating).toBe(4.8);
    expect(history[0]?.evidenceId).toBeDefined();

    // The latest collection updates the listing snapshot but not the history.
    expect(harness.listings.findById(listing.id)?.price).toBe(30);
    expect(harness.observations.latestForListing(listing.id)?.price).toBe(25);
  });

  it('deduplicates sellers by platform and external id and appends seller history', async () => {
    await run([rawItem({ seller: { externalId: 'etsy-shop-1001', name: 'Studio A' } })], T1, 'c1');
    await run([rawItem({ seller: { externalId: 'etsy-shop-1001', name: 'Studio B' } })], T2, 'c2');
    await run([rawItem({ seller: { externalId: 'etsy-shop-1001', name: 'Studio C' } })], T2, 'c3');

    expect(harness.sellers.list()).toHaveLength(1);
    const seller = harness.sellers.findByPlatformExternalId('etsy', 'etsy-shop-1001');
    expect(seller).toMatchObject({ name: 'Studio C' });

    const listing = harness.listings.findByPlatformExternalId('etsy', 'etsy-listing-1001');
    expect(listing?.sellerId).toBe(seller?.id);

    if (seller === undefined) {
      return;
    }
    expect(harness.sellers.listObservations(seller.id)).toEqual([
      expect.objectContaining({ observedAt: T1, averageRating: 4.8 }),
      expect.objectContaining({ observedAt: T2, averageRating: 4.8 }),
    ]);
  });

  it('writes product match proposals without merging listings', async () => {
    const result = await run(
      [
        rawItem({
          platform: 'etsy',
          externalId: 'etsy-1',
          title: 'Botanical Wall Art Print Poster Set',
          attributes: { category: 'art-prints', material: 'paper', color: 'green' },
        }),
        rawItem({
          platform: 'temu',
          externalId: 'temu-1',
          title: 'Botanical Wall Art Print Poster',
          url: 'https://www.temu.com/goods.html?id=1',
          attributes: { category: 'art-prints', material: 'paper', color: 'green' },
        }),
      ],
      T1,
      'matching-1',
    );

    expect(result.matches.length).toBeGreaterThan(0);
    const proposals = harness.matches.listPending();
    expect(proposals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          matchType: 'similar_product',
          confidence: expect.any(Number),
        }),
      ]),
    );
    expect(proposals[0]?.sourceListingId).not.toBe(proposals[0]?.targetListingId);

    // Matching is a proposal: the listings stay separate until a human confirms.
    const etsy = harness.listings.findByPlatformExternalId('etsy', 'etsy-1');
    const temu = harness.listings.findByPlatformExternalId('temu', 'temu-1');
    expect(etsy?.productId).toBeUndefined();
    expect(temu?.productId).toBeUndefined();
    expect(etsy?.id).not.toBe(temu?.id);
  });
});
