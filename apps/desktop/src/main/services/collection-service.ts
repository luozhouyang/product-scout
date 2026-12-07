import type { CollectResultPayload } from '@product-intelligence/contracts';
import { CollectResultPayloadSchema } from '@product-intelligence/contracts';
import type { AdapterListing } from '@product-intelligence/data-engine';
import {
  runDataPipeline,
  type PipelineDeps,
  type PipelineResult,
} from '@product-intelligence/data-engine';
import {
  EvidenceRepository,
  ListingRepository,
  ObservationRepository,
  reviews,
  type DatabaseHandle,
} from '@product-intelligence/database';

/**
 * CollectionService (Spec §10.1, implementation Step 5).
 *
 * Bridges native-messaging `collect.result` payloads into the data pipeline and
 * the SQLite repositories. Chunk idempotency is keyed by the documented
 * `${taskId}:${pageIndex}:${chunkIndex}` identity.
 *
 * NOTE: `@product-intelligence/database` currently has no
 * `collection_result_chunks` table, so replay protection is in-memory only for
 * the lifetime of this service instance. A persistent chunk table/repository
 * must replace `processedChunks` when the schema gains one; the pipeline's
 * `chunks` port is already wired for that swap.
 */

export type CollectionServiceErrorCode = 'invalid_payload';

export class CollectionServiceError extends Error {
  constructor(
    readonly code: CollectionServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CollectionServiceError';
  }
}

export interface CollectionServiceOptions {
  db: DatabaseHandle;
  /** Override for tests or alternative pipeline implementations. */
  pipeline?: (
    raw: Parameters<typeof runDataPipeline>[0],
    deps: PipelineDeps,
  ) => Promise<PipelineResult>;
}

export interface CollectionOutcome {
  chunkKey: string;
  skipped: boolean;
  skippedRecords: number;
  result: PipelineResult | undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const strings = value.filter((item): item is string => typeof item === 'string');
  return strings.length > 0 ? strings : undefined;
}

function sellerRef(value: unknown): { externalId: string; name?: string } | undefined {
  const record = asRecord(value);
  if (record === undefined || typeof record.externalId !== 'string') {
    return undefined;
  }
  return typeof record.name === 'string'
    ? { externalId: record.externalId, name: record.name }
    : { externalId: record.externalId };
}

function toAdapterListing(
  value: unknown,
  payload: CollectResultPayload,
): AdapterListing | undefined {
  const record = asRecord(value);
  if (record === undefined) {
    return undefined;
  }

  const url =
    typeof record.url === 'string' && record.url.length > 0 ? record.url : payload.pageUrl;
  const images = stringArray(record.images) ?? stringArray(record.imageUrls);
  const seller = sellerRef(record.seller);
  const attributes = asRecord(record.attributes);

  return {
    platform: payload.platform,
    externalId: typeof record.externalId === 'string' ? record.externalId : '',
    title: typeof record.title === 'string' ? record.title : '',
    url,
    ...(typeof record.description === 'string' ? { description: record.description } : {}),
    ...(typeof record.price === 'number' || typeof record.price === 'string'
      ? { price: record.price }
      : {}),
    ...(typeof record.currency === 'string' ? { currency: record.currency } : {}),
    ...(typeof record.rating === 'number' ? { rating: record.rating } : {}),
    ...(typeof record.reviewCount === 'number' ? { reviewCount: record.reviewCount } : {}),
    ...(typeof record.category === 'string' ? { category: record.category } : {}),
    ...(images === undefined ? {} : { images }),
    ...(seller === undefined ? {} : { seller }),
    ...(attributes === undefined ? {} : { attributes }),
    source: {
      sourceUrl: payload.pageUrl,
      collectedAt: payload.extractedAt,
      extractionMethod: 'extension',
    },
  };
}

export class CollectionService {
  private readonly db: DatabaseHandle;
  private readonly runPipeline: NonNullable<CollectionServiceOptions['pipeline']>;
  private readonly processedChunks = new Map<string, PipelineResult>();
  private readonly inFlight = new Map<
    string,
    Promise<{ result: PipelineResult; skippedRecords: number }>
  >();

  constructor(options: CollectionServiceOptions) {
    this.db = options.db;
    this.runPipeline = options.pipeline ?? runDataPipeline;
  }

  hasProcessed(chunkKey: string): boolean {
    return this.processedChunks.has(chunkKey);
  }

  async processResult(payload: CollectResultPayload): Promise<CollectionOutcome> {
    const parsed = CollectResultPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new CollectionServiceError(
        'invalid_payload',
        `invalid collect result payload: ${parsed.error.message}`,
      );
    }

    const result = parsed.data;
    const chunkKey = `${result.taskId}:${result.pageIndex ?? 0}:${result.chunkIndex ?? 0}`;

    const processed = this.processedChunks.get(chunkKey);
    if (processed !== undefined) {
      return { chunkKey, skipped: true, skippedRecords: 0, result: processed };
    }

    const pending = this.inFlight.get(chunkKey);
    if (pending !== undefined) {
      const settled = await pending;
      return {
        chunkKey,
        skipped: true,
        skippedRecords: settled.skippedRecords,
        result: this.processedChunks.get(chunkKey) ?? settled.result,
      };
    }

    const promise = this.ingest(result, chunkKey);
    this.inFlight.set(chunkKey, promise);

    try {
      const ingested = await promise;
      this.processedChunks.set(chunkKey, ingested.result);
      return {
        chunkKey,
        skipped: false,
        skippedRecords: ingested.skippedRecords,
        result: ingested.result,
      };
    } finally {
      this.inFlight.delete(chunkKey);
    }
  }

  private async ingest(
    payload: CollectResultPayload,
    chunkKey: string,
  ): Promise<{ result: PipelineResult; skippedRecords: number }> {
    const db = this.db.db;
    const listingRepository = new ListingRepository(db);
    const observationRepository = new ObservationRepository(db);
    const evidenceRepository = new EvidenceRepository(db);

    const items: AdapterListing[] = [];
    let skippedRecords = 0;

    for (const record of payload.records) {
      const listing = toAdapterListing(record, payload);
      if (listing === undefined) {
        skippedRecords += 1;
        continue;
      }
      items.push(listing);
    }

    const result = await this.runPipeline(
      {
        items,
        chunkId: chunkKey,
        sourceId: payload.platform,
        collectedAt: payload.extractedAt,
      },
      {
        listings: {
          upsert: (input) => listingRepository.upsert(input),
          findByPlatformExternalId: (platform, externalId) =>
            listingRepository.findByPlatformExternalId(platform, externalId),
        },
        observations: {
          insert: (input) => observationRepository.insert(input),
        },
        evidence: {
          insertMany: (inputs) => evidenceRepository.insertMany(inputs),
        },
        reviews: {
          insertMany: (inputs) => {
            if (inputs.length === 0) {
              return;
            }
            db.insert(reviews)
              .values(
                inputs.map((input) => ({
                  id: input.id,
                  listingId: input.listingId,
                  externalId: input.externalId,
                  rating: input.rating,
                  content: input.content,
                  language: input.language ?? null,
                  country: input.country ?? null,
                  createdAt: input.createdAt,
                  collectedAt: input.collectedAt,
                  evidenceId: null,
                })),
              )
              .onConflictDoNothing()
              .run();
          },
        },
        chunks: {
          has: (id) => this.processedChunks.has(id),
          save: () => {
            // Persisted after the whole pipeline succeeds (see processResult).
          },
        },
        sourceId: payload.platform,
        now: payload.extractedAt,
      },
    );

    return { result, skippedRecords };
  }
}
