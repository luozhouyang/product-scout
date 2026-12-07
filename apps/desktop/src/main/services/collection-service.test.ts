import type { CollectResultPayload } from '@product-intelligence/contracts';
import { runDataPipeline } from '@product-intelligence/data-engine';
import {
  CollectionChunkRepository,
  createDatabase,
  ListingRepository,
  ObservationRepository,
  type DatabaseHandle,
} from '@product-intelligence/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CollectionService, CollectionServiceError } from './collection-service.ts';

let handle: DatabaseHandle;
let service: CollectionService;

function payload(overrides: Partial<CollectResultPayload> = {}): CollectResultPayload {
  return {
    taskId: 'task-1',
    platform: 'etsy',
    pageUrl: 'https://www.etsy.com/search?q=wall+art',
    records: [
      {
        externalId: 'listing-1',
        title: 'Botanical Wall Art',
        url: 'https://www.etsy.com/listing/1',
        price: '$24.00',
        currency: 'USD',
      },
      {
        externalId: 'listing-1',
        title: 'Botanical Wall Art',
        url: 'https://www.etsy.com/listing/1',
        price: '$24.00',
        currency: 'USD',
      },
    ],
    extractedAt: '2026-12-07T00:00:00.000Z',
    pageIndex: 0,
    chunkIndex: 0,
    warnings: [],
    ...overrides,
  };
}

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
  service = new CollectionService({ db: handle });
});

afterEach(() => {
  handle.close();
});

describe('CollectionService', () => {
  it('normalizes records and writes listings, observations and evidence', async () => {
    const outcome = await service.processResult(payload());

    expect(outcome.skipped).toBe(false);
    expect(outcome.chunkKey).toBe('task-1:0:0');
    expect(outcome.result?.listings).toHaveLength(1);
    expect(outcome.result?.counts.observations).toBe(1);

    const listings = new ListingRepository(handle.db);
    expect(listings.findByPlatformExternalId('etsy', 'listing-1')?.title).toBe(
      'Botanical Wall Art',
    );

    const observations = new ObservationRepository(handle.db).listByListing(
      listings.findByPlatformExternalId('etsy', 'listing-1')?.id ?? '',
    );
    expect(observations).toHaveLength(1);
    expect(observations[0]?.price).toBe(24);
  });

  it('treats a replayed task/page/chunk as a no-op', async () => {
    await service.processResult(payload());
    const replay = await service.processResult(payload());

    expect(replay.skipped).toBe(true);
    expect(service.hasProcessed('task-1:0:0')).toBe(true);

    const chunks = new CollectionChunkRepository(handle.db).listByTask('task-1');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.processedAt).toBe('2026-12-07T00:00:00.000Z');

    const listing = new ListingRepository(handle.db).findByPlatformExternalId('etsy', 'listing-1');
    expect(new ObservationRepository(handle.db).listByListing(listing?.id ?? '')).toHaveLength(1);
  });

  it('skips a chunk after a service restart using the persistent store', async () => {
    await service.processResult(payload());

    const evidenceCount = (): number =>
      (handle.db.$client.prepare('SELECT COUNT(*) AS n FROM evidence').get() as { n: number }).n;
    const evidenceBefore = evidenceCount();

    const restarted = new CollectionService({ db: handle });
    const replay = await restarted.processResult(payload());

    expect(replay.skipped).toBe(true);
    expect(restarted.hasProcessed('task-1:0:0')).toBe(true);
    expect(new CollectionChunkRepository(handle.db).listByTask('task-1')).toHaveLength(1);

    const listing = new ListingRepository(handle.db).findByPlatformExternalId('etsy', 'listing-1');
    expect(new ObservationRepository(handle.db).listByListing(listing?.id ?? '')).toHaveLength(1);
    expect(evidenceCount()).toBe(evidenceBefore);
  });

  it('retries an unprocessed chunk after a partial failure without duplicate observations', async () => {
    let failOnce = true;
    const flaky = new CollectionService({
      db: handle,
      pipeline: async (raw, deps) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('simulated pipeline failure');
        }
        return runDataPipeline(raw, deps);
      },
    });

    await expect(flaky.processResult(payload())).rejects.toThrow('simulated pipeline failure');
    expect(new CollectionChunkRepository(handle.db).isProcessed('task-1', 0, 0)).toBe(false);

    const retried = await flaky.processResult(payload());
    expect(retried.skipped).toBe(false);

    const listing = new ListingRepository(handle.db).findByPlatformExternalId('etsy', 'listing-1');
    expect(new ObservationRepository(handle.db).listByListing(listing?.id ?? '')).toHaveLength(1);
    expect(new CollectionChunkRepository(handle.db).isProcessed('task-1', 0, 0)).toBe(true);
  });

  it('keys chunks by page and chunk index', async () => {
    await service.processResult(payload({ chunkIndex: 0 }));
    const nextChunk = await service.processResult(payload({ chunkIndex: 1 }));

    expect(nextChunk.skipped).toBe(false);
    expect(service.hasProcessed('task-1:0:1')).toBe(true);
  });

  it('synthesizes distinct ids for records without external ids', async () => {
    const outcome = await service.processResult(
      payload({
        records: [
          {
            title: 'Botanical Wall Art',
            url: 'https://www.etsy.com/listing/1',
          },
          {
            title: 'Geometric Wall Art',
            url: 'https://www.etsy.com/listing/2',
          },
        ],
      }),
    );

    expect(outcome.result?.listings).toHaveLength(2);
    expect(
      outcome.result?.listings.every((listing) => listing.externalId.startsWith('synth-')),
    ).toBe(true);
  });

  it('rejects invalid payloads and skips non-object records', async () => {
    await expect(
      service.processResult({ ...payload(), taskId: '' } as CollectResultPayload),
    ).rejects.toMatchObject({ code: 'invalid_payload' } satisfies Partial<CollectionServiceError>);

    const outcome = await service.processResult(payload({ records: [null, 'nope', 42] }));
    expect(outcome.skippedRecords).toBe(3);
  });
});
