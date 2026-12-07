import type { CollectResultPayload } from '@product-intelligence/contracts';
import { CollectResultPayloadSchema } from '@product-intelligence/contracts';
import type { AdapterListing } from '@product-intelligence/data-engine';
import {
  runDataPipeline,
  type PipelineDeps,
  type PipelineResult,
} from '@product-intelligence/data-engine';
import {
  CollectionChunkRepository,
  EvidenceRepository,
  ListingRepository,
  ObservationRepository,
  reviews,
  type DatabaseHandle,
} from '@product-intelligence/database';
import { newId } from '@product-intelligence/shared';

/**
 * CollectionService (Spec §10.1, implementation Step 5).
 *
 * Bridges native-messaging `collect.result` payloads into the data pipeline and
 * the SQLite repositories. Chunk idempotency is keyed by the documented
 * `${taskId}:${pageIndex}:${chunkIndex}` identity and persisted in
 * `collection_result_chunks`, so replay protection survives process restarts.
 * The raw payload is stored before ingestion and marked processed only after
 * the pipeline succeeds; a crashed run can be retried with idempotent
 * observation/review inserts.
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
  /** Override the persistent chunk store (defaults to the database). */
  chunks?: CollectionChunkRepository;
}

export interface CollectionOutcome {
  chunkKey: string;
  skipped: boolean;
  skippedRecords: number;
  result: PipelineResult | undefined;
}

interface IngestOutcome {
  result: PipelineResult | undefined;
  skipped: boolean;
  skippedRecords: number;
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

interface ChunkIdentity {
  taskId: string;
  pageIndex: number;
  chunkIndex: number;
}

function chunkIdentity(payload: CollectResultPayload): ChunkIdentity {
  return {
    taskId: payload.taskId,
    pageIndex: payload.pageIndex ?? 0,
    chunkIndex: payload.chunkIndex ?? 0,
  };
}

function chunkKeyOf(identity: ChunkIdentity): string {
  return `${identity.taskId}:${identity.pageIndex}:${identity.chunkIndex}`;
}

function parseChunkKey(key: string): ChunkIdentity | undefined {
  const parts = key.split(':');
  if (parts.length < 3) {
    return undefined;
  }
  const chunkIndex = Number(parts.at(-1));
  const pageIndex = Number(parts.at(-2));
  const taskId = parts.slice(0, -2).join(':');
  if (taskId.length === 0 || !Number.isInteger(pageIndex) || !Number.isInteger(chunkIndex)) {
    return undefined;
  }
  return { taskId, pageIndex, chunkIndex };
}

export class CollectionService {
  private readonly db: DatabaseHandle;
  private readonly runPipeline: NonNullable<CollectionServiceOptions['pipeline']>;
  private readonly chunks: CollectionChunkRepository;
  private readonly inFlight = new Map<string, Promise<IngestOutcome>>();

  constructor(options: CollectionServiceOptions) {
    this.db = options.db;
    this.runPipeline = options.pipeline ?? runDataPipeline;
    this.chunks = options.chunks ?? new CollectionChunkRepository(options.db.db);
  }

  hasProcessed(chunkKey: string): boolean {
    const identity = parseChunkKey(chunkKey);
    return identity === undefined
      ? false
      : this.chunks.isProcessed(identity.taskId, identity.pageIndex, identity.chunkIndex);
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
    const identity = chunkIdentity(result);
    const chunkKey = chunkKeyOf(identity);

    if (this.chunks.isProcessed(identity.taskId, identity.pageIndex, identity.chunkIndex)) {
      return { chunkKey, skipped: true, skippedRecords: 0, result: undefined };
    }

    const pending = this.inFlight.get(chunkKey);
    if (pending !== undefined) {
      const settled = await pending;
      return {
        chunkKey,
        skipped: true,
        skippedRecords: settled.skippedRecords,
        result: settled.result,
      };
    }

    const promise = this.ingest(result, chunkKey, identity);
    this.inFlight.set(chunkKey, promise);

    try {
      const ingested = await promise;
      return {
        chunkKey,
        skipped: ingested.skipped,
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
    identity: ChunkIdentity,
  ): Promise<IngestOutcome> {
    const db = this.db.db;
    const listingRepository = new ListingRepository(db);
    const observationRepository = new ObservationRepository(db);
    const evidenceRepository = new EvidenceRepository(db);

    // Audit row first: a failed run leaves it unprocessed and retryable.
    const saved = this.chunks.save({
      id: newId(),
      taskId: identity.taskId,
      pageIndex: identity.pageIndex,
      chunkIndex: identity.chunkIndex,
      payload,
    });

    if (saved.record.processedAt !== undefined) {
      return { result: undefined, skipped: true, skippedRecords: 0 };
    }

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
          // The pipeline uses deterministic observation ids per chunk, so a
          // retried chunk must not throw on the primary key.
          insert: (input) => observationRepository.insertOrIgnore(input),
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
        sourceId: payload.platform,
        now: payload.extractedAt,
      },
    );

    this.chunks.markProcessed(
      identity.taskId,
      identity.pageIndex,
      identity.chunkIndex,
      payload.extractedAt,
    );

    return { result, skipped: false, skippedRecords };
  }
}
