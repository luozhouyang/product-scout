import { createHash } from 'node:crypto';

import type {
  DataQuality,
  Evidence,
  EvidenceSourceType,
  JsonObject,
  NormalizedListing,
  NormalizedReview,
} from '@product-intelligence/contracts';
import { newId } from '@product-intelligence/shared';

import { deduplicateListings, deduplicateReviews } from './deduplication/deduplicator.ts';
import { generateEvidence } from './evidence/evidence-generator.ts';
import {
  normalizeListing,
  syntheticExternalId,
  type AdapterListing,
} from './normalization/listing-normalizer.ts';
import { assessQuality } from './quality/quality-assessor.ts';

/**
 * Collection result pipeline (Spec §10.1):
 *
 *   raw adapter payload -> normalization -> deduplication -> evidence
 *   -> injected repositories (listings, observations, reviews, evidence).
 *
 * The pipeline never opens files or a database itself. The desktop
 * `CollectionService` injects repository ports backed by
 * `@product-intelligence/database`, which keeps this package unit-testable and
 * free of Electron dependencies.
 */

export interface PipelineRawReview {
  listingExternalId: string;
  externalId: string;
  rating: number;
  content: string;
  language?: string;
  country?: string;
  createdAt: string;
}

export interface PipelineRawInput {
  items: AdapterListing[];
  reviews?: PipelineRawReview[];
  /** Stable chunk id used for replay protection. Hash of the payload if omitted. */
  chunkId?: string;
  sourceId?: string;
  collectedAt?: string;
}

export interface PipelineListingUpsert {
  id: string;
  platformId: string;
  externalId: string;
  url: string;
  title: string;
  description?: string;
  price?: number;
  currency?: string;
  category?: string;
  imageUrls: string[];
  attributes: JsonObject;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface PipelineObservationInsert {
  id: string;
  listingId: string;
  observedAt: string;
  price?: number;
  currency?: string;
  reviewCount?: number;
  rating?: number;
  sourceId: string;
  evidenceId?: string;
}

export interface PipelineReviewInsert {
  id: string;
  listingId: string;
  externalId: string;
  rating: number;
  content: string;
  language?: string;
  country?: string;
  createdAt: string;
  collectedAt: string;
}

export interface PipelineListingPort {
  upsert(input: PipelineListingUpsert): { id: string };
  findByPlatformExternalId?(platform: string, externalId: string): { id: string } | undefined;
}

export interface PipelineObservationPort {
  insert(input: PipelineObservationInsert): unknown;
}

export interface PipelineReviewPort {
  insertMany?(inputs: PipelineReviewInsert[]): unknown;
}

export interface PipelineEvidencePort {
  insertMany(inputs: Evidence[]): unknown;
}

export interface PipelineChunkPort {
  has(chunkId: string): boolean;
  save?(input: { id: string; sourceId: string; payload: unknown }): void;
}

export interface PipelineDeps {
  listings: PipelineListingPort;
  observations?: PipelineObservationPort;
  reviews?: PipelineReviewPort;
  evidence?: PipelineEvidencePort;
  /** Optional audit log of raw collection chunks; replaying a chunk is a no-op. */
  chunks?: PipelineChunkPort;
  sourceId?: string;
  sourceType?: EvidenceSourceType;
  now?: string;
}

export interface PipelineQuality {
  platform: string;
  externalId: string;
  quality: DataQuality;
}

export interface PipelineResult {
  chunkId: string;
  skipped: boolean;
  listings: NormalizedListing[];
  reviews: NormalizedReview[];
  evidence: Evidence[];
  quality: PipelineQuality[];
  warnings: string[];
  counts: {
    listings: number;
    observations: number;
    reviews: number;
    evidence: number;
  };
}

function stableHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function rawKey(raw: AdapterListing): string {
  const platform = raw.platform.trim().toLowerCase();
  const externalId = raw.externalId.trim();
  return `${platform}\u0000${externalId.length > 0 ? externalId : syntheticExternalId(raw)}`;
}

function listingKey(listing: NormalizedListing): string {
  return `${listing.platform}\u0000${listing.externalId.trim()}`;
}

export async function runDataPipeline(
  raw: PipelineRawInput,
  deps: PipelineDeps,
): Promise<PipelineResult> {
  const collectedAt = raw.collectedAt ?? deps.now ?? new Date().toISOString();
  const chunkId =
    raw.chunkId ?? stableHash(JSON.stringify({ items: raw.items, reviews: raw.reviews ?? [] }));

  if (deps.chunks?.has(chunkId) === true) {
    return {
      chunkId,
      skipped: true,
      listings: [],
      reviews: [],
      evidence: [],
      quality: [],
      warnings: [],
      counts: { listings: 0, observations: 0, reviews: 0, evidence: 0 },
    };
  }

  const warnings: string[] = [];
  const normalized = raw.items.map((item) => normalizeListing(item, { now: collectedAt }));
  const deduplicated = deduplicateListings(normalized);

  const rawByKey = new Map<string, AdapterListing>();
  for (const item of raw.items) {
    const key = rawKey(item);
    if (!rawByKey.has(key)) {
      rawByKey.set(key, item);
    }
  }

  const sourceId = raw.sourceId ?? deps.sourceId;
  const persisted: Array<{ listing: NormalizedListing; id: string; raw?: AdapterListing }> = [];
  const allEvidence: Evidence[] = [];
  const allReviews: NormalizedReview[] = [];
  const quality: PipelineQuality[] = [];
  let observationCount = 0;

  for (const listing of deduplicated) {
    const adapterRaw = rawByKey.get(listingKey(listing));
    const existing = deps.listings.findByPlatformExternalId?.(listing.platform, listing.externalId);
    const record = deps.listings.upsert({
      id: existing?.id ?? newId(),
      platformId: listing.platform,
      externalId: listing.externalId,
      url: listing.url,
      title: listing.title,
      ...(listing.description === undefined ? {} : { description: listing.description }),
      ...(listing.price === undefined
        ? {}
        : { price: listing.price.amount, currency: listing.price.currency }),
      ...(listing.category === undefined ? {} : { category: listing.category }),
      imageUrls: listing.images,
      attributes: listing.attributes,
      firstSeenAt: collectedAt,
      lastSeenAt: collectedAt,
    });

    persisted.push({
      listing,
      id: record.id,
      ...(adapterRaw === undefined ? {} : { raw: adapterRaw }),
    });
    const listingEvidence = generateEvidence({
      listing,
      ...(adapterRaw === undefined ? {} : { raw: adapterRaw }),
      ...(sourceId === undefined ? {} : { sourceId }),
      ...(deps.sourceType === undefined ? {} : { sourceType: deps.sourceType }),
      observedAt: collectedAt,
      collectedAt,
    });
    allEvidence.push(...listingEvidence);

    const presentFields = ['title', 'url'];
    if (listing.price !== undefined) {
      presentFields.push('price');
    }
    if (listing.description !== undefined) {
      presentFields.push('description');
    }
    if (listing.rating !== undefined) {
      presentFields.push('rating');
    }
    if (listing.reviewCount !== undefined) {
      presentFields.push('reviewCount');
    }
    if (listing.seller !== undefined) {
      presentFields.push('seller');
    }
    if (listing.images.length > 0) {
      presentFields.push('images');
    }
    if (listing.category !== undefined) {
      presentFields.push('category');
    }

    const fieldConfidences: Record<string, number> = {};
    for (const entry of listingEvidence) {
      if (entry.fieldPath !== undefined && entry.confidence !== undefined) {
        fieldConfidences[entry.fieldPath] = entry.confidence;
      }
    }

    quality.push({
      platform: listing.platform,
      externalId: listing.externalId,
      quality: assessQuality({
        requiredFields: ['title', 'price', 'url'],
        presentFields,
        fieldConfidences,
        sourceType: deps.sourceType ?? 'marketplace',
        lastUpdatedAt: collectedAt,
        now: collectedAt,
      }),
    });

    if (deps.observations !== undefined) {
      const priceEvidence = listingEvidence.find((entry) => entry.fieldPath === 'price');
      const observationId = stableHash(
        `${chunkId}\u0000${listing.platform}\u0000${listing.externalId}`,
      );
      deps.observations.insert({
        id: observationId,
        listingId: record.id,
        observedAt: collectedAt,
        ...(listing.price === undefined
          ? {}
          : { price: listing.price.amount, currency: listing.price.currency }),
        ...(listing.reviewCount === undefined ? {} : { reviewCount: listing.reviewCount }),
        ...(listing.rating === undefined ? {} : { rating: listing.rating }),
        sourceId: sourceId ?? listing.platform,
        ...(priceEvidence === undefined ? {} : { evidenceId: priceEvidence.id }),
      });
      observationCount += 1;
    }
  }

  if (deps.reviews !== undefined && raw.reviews !== undefined) {
    const listingsByExternalId = new Map<string, { id: string }>();
    for (const entry of persisted) {
      if (!listingsByExternalId.has(entry.listing.externalId)) {
        listingsByExternalId.set(entry.listing.externalId, { id: entry.id });
      }
    }

    for (const review of raw.reviews) {
      const target = listingsByExternalId.get(review.listingExternalId);
      if (target === undefined) {
        warnings.push(`review skipped: listing not found (${review.listingExternalId})`);
        continue;
      }
      if (!Number.isFinite(review.rating) || review.rating < 0 || review.rating > 5) {
        warnings.push(`review skipped: invalid rating (${review.externalId})`);
        continue;
      }
      allReviews.push({
        id: newId(),
        listingId: target.id,
        externalId: review.externalId,
        rating: review.rating,
        content: review.content,
        ...(review.language === undefined ? {} : { language: review.language }),
        ...(review.country === undefined ? {} : { country: review.country }),
        createdAt: review.createdAt,
        collectedAt,
      });
    }
  }

  const uniqueReviews = deduplicateReviews(allReviews);

  if (deps.evidence !== undefined && allEvidence.length > 0) {
    deps.evidence.insertMany(allEvidence);
  }
  if (deps.reviews?.insertMany !== undefined && uniqueReviews.length > 0) {
    deps.reviews.insertMany(
      uniqueReviews.map((review) => ({
        id: review.id,
        listingId: review.listingId,
        externalId: review.externalId,
        rating: review.rating,
        content: review.content,
        ...(review.language === undefined ? {} : { language: review.language }),
        ...(review.country === undefined ? {} : { country: review.country }),
        createdAt: review.createdAt,
        collectedAt: review.collectedAt,
      })),
    );
  }

  deps.chunks?.save?.({
    id: chunkId,
    sourceId: sourceId ?? 'unknown',
    payload: raw,
  });

  return {
    chunkId,
    skipped: false,
    listings: persisted.map((entry) => entry.listing),
    reviews: uniqueReviews,
    evidence: allEvidence,
    quality,
    warnings,
    counts: {
      listings: persisted.length,
      observations: observationCount,
      reviews: uniqueReviews.length,
      evidence: allEvidence.length,
    },
  };
}
