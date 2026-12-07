import { createHash } from 'node:crypto';

import type {
  DataQuality,
  Evidence,
  EvidenceSourceType,
  JsonObject,
  ListingObservation,
  NormalizedListing,
  NormalizedReview,
  ProductMatch,
  SellerObservation,
} from '@product-intelligence/contracts';
import { newId } from '@product-intelligence/shared';

import { deduplicateListings, deduplicateReviews } from './deduplication/deduplicator.ts';
import {
  ProductMatcher,
  type MatchCandidate,
  type ProductMatcherOptions,
} from './entity-resolution/product-matcher.ts';
import { generateEvidence } from './evidence/evidence-generator.ts';
import {
  normalizeListing,
  syntheticExternalId,
  type AdapterListing,
} from './normalization/listing-normalizer.ts';
import {
  tryBuildListingObservation,
  tryBuildSellerObservation,
} from './observations/observation-builder.ts';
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
  sellerId?: string;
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
  price?: number | undefined;
  currency?: string | undefined;
  reviewCount?: number | undefined;
  rating?: number | undefined;
  salesEstimate?: number | undefined;
  revenueEstimate?: number | undefined;
  rank?: number | undefined;
  stockStatus?: string | undefined;
  sourceId: string;
  evidenceId?: string | undefined;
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
  /** Optional replay-safe write; used when the database supports it. */
  insertOrIgnore?(input: PipelineObservationInsert): unknown;
}

export interface PipelineSellerUpsert {
  id: string;
  platform: string;
  externalId: string;
  name?: string;
}

export interface PipelineSellerPort {
  upsert(input: PipelineSellerUpsert): { id: string };
  /** Optional append-only seller history. */
  observe?(observation: SellerObservation): unknown;
}

export interface PipelineMatchPort {
  insertMany(matches: ProductMatch[]): unknown;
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
  sellers?: PipelineSellerPort;
  matches?: PipelineMatchPort;
  /** Optional audit log of raw collection chunks; replaying a chunk is a no-op. */
  chunks?: PipelineChunkPort;
  sourceId?: string;
  sourceType?: EvidenceSourceType;
  /** Tuning for entity-resolution proposals; defaults live in ProductMatcher. */
  matcherOptions?: ProductMatcherOptions;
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
  matches: ProductMatch[];
  warnings: string[];
  counts: {
    listings: number;
    observations: number;
    reviews: number;
    evidence: number;
    matches: number;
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

type SellerResolution =
  | { kind: 'none' }
  | { kind: 'missing_external_id' }
  | { kind: 'persisted'; id: string };

interface SellerAggregate {
  sellerId: string;
  platform: string;
  externalId: string;
  listingCount: number;
  totalReviewCount: number;
  ratingSum: number;
  ratingCount: number;
  evidenceId?: string;
}

function resolveSeller(
  listing: NormalizedListing,
  port: PipelineSellerPort | undefined,
): SellerResolution {
  if (listing.seller === undefined || port === undefined) {
    return { kind: 'none' };
  }
  if (listing.seller.externalId.trim().length === 0) {
    return { kind: 'missing_external_id' };
  }

  const seller = port.upsert({
    id: newId(),
    platform: listing.platform,
    externalId: listing.seller.externalId.trim(),
    ...(listing.seller.name === undefined ? {} : { name: listing.seller.name }),
  });
  return { kind: 'persisted', id: seller.id };
}

function accumulateSeller(
  aggregates: Map<string, SellerAggregate>,
  listing: NormalizedListing,
  sellerId: string,
  evidenceId: string | undefined,
): void {
  if (listing.seller === undefined) {
    return;
  }

  const key = `${listing.platform}\u0000${listing.seller.externalId.trim()}`;
  const aggregate = aggregates.get(key) ?? {
    sellerId,
    platform: listing.platform,
    externalId: listing.seller.externalId.trim(),
    listingCount: 0,
    totalReviewCount: 0,
    ratingSum: 0,
    ratingCount: 0,
  };

  aggregate.listingCount += 1;
  aggregate.totalReviewCount += listing.reviewCount ?? 0;
  if (listing.rating !== undefined) {
    aggregate.ratingSum += listing.rating;
    aggregate.ratingCount += 1;
  }
  if (aggregate.evidenceId === undefined && evidenceId !== undefined) {
    aggregate.evidenceId = evidenceId;
  }

  aggregates.set(key, aggregate);
}

function persistSellerHistory(
  aggregates: Map<string, SellerAggregate>,
  port: PipelineSellerPort | undefined,
  collectedAt: string,
  sourceId: string | undefined,
  warnings: string[],
): void {
  if (port?.observe === undefined) {
    return;
  }

  for (const aggregate of aggregates.values()) {
    if (aggregate.ratingCount === 0) {
      warnings.push(
        `seller observation skipped: no rating (${aggregate.platform}:${aggregate.externalId})`,
      );
      continue;
    }

    const built = tryBuildSellerObservation({
      sellerId: aggregate.sellerId,
      observedAt: collectedAt,
      listingCount: aggregate.listingCount,
      totalReviewCount: aggregate.totalReviewCount,
      averageRating: aggregate.ratingSum / aggregate.ratingCount,
      sourceId: sourceId ?? aggregate.platform,
      ...(aggregate.evidenceId === undefined ? {} : { evidenceId: aggregate.evidenceId }),
    });

    if (built.observation === undefined) {
      warnings.push(
        `seller observation skipped: ${built.issues.map((issue) => issue.field).join(', ')} (${aggregate.platform}:${aggregate.externalId})`,
      );
    } else {
      port.observe(built.observation);
    }
  }
}

function toMatchCandidate(entry: { listing: NormalizedListing; id: string }): MatchCandidate {
  return {
    listingId: entry.id,
    platform: entry.listing.platform,
    externalId: entry.listing.externalId,
    title: entry.listing.title,
    ...(entry.listing.category === undefined ? {} : { category: entry.listing.category }),
    attributes: entry.listing.attributes,
  };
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
      matches: [],
      warnings: [],
      counts: { listings: 0, observations: 0, reviews: 0, evidence: 0, matches: 0 },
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
  const allMatches: ProductMatch[] = [];
  const quality: PipelineQuality[] = [];
  const sellerStats = new Map<string, SellerAggregate>();
  let observationCount = 0;

  for (const listing of deduplicated) {
    const adapterRaw = rawByKey.get(listingKey(listing));
    const listingEvidence = generateEvidence({
      listing,
      ...(adapterRaw === undefined ? {} : { raw: adapterRaw }),
      ...(sourceId === undefined ? {} : { sourceId }),
      ...(deps.sourceType === undefined ? {} : { sourceType: deps.sourceType }),
      observedAt: collectedAt,
      collectedAt,
    });

    const seller = resolveSeller(listing, deps.sellers);
    if (seller.kind === 'missing_external_id') {
      warnings.push(
        `seller skipped: missing external id (${listing.platform}:${listing.externalId})`,
      );
    }
    if (seller.kind === 'persisted') {
      accumulateSeller(sellerStats, listing, seller.id, listingEvidence[0]?.id);
    }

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
      ...(seller.kind === 'persisted' ? { sellerId: seller.id } : {}),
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
      const built = tryBuildListingObservation({
        listingId: record.id,
        observedAt: collectedAt,
        sourceId: sourceId ?? listing.platform,
        ...(listing.price === undefined
          ? {}
          : { price: listing.price.amount, currency: listing.price.currency }),
        ...(listing.reviewCount === undefined ? {} : { reviewCount: listing.reviewCount }),
        ...(listing.rating === undefined ? {} : { rating: listing.rating }),
        ...(priceEvidence === undefined ? {} : { evidenceId: priceEvidence.id }),
      });

      if (built.observation === undefined) {
        warnings.push(
          `observation skipped: ${built.issues.map((issue) => issue.field).join(', ')} (${listing.platform}:${listing.externalId})`,
        );
      } else {
        for (const issue of built.issues) {
          warnings.push(`observation ${issue.field} dropped (${issue.message})`);
        }
        if (deps.observations.insertOrIgnore !== undefined) {
          deps.observations.insertOrIgnore(built.observation);
        } else {
          deps.observations.insert(built.observation);
        }
        observationCount += 1;
      }
    }
  }

  persistSellerHistory(sellerStats, deps.sellers, collectedAt, sourceId, warnings);

  if (deps.matches !== undefined && persisted.length > 1) {
    const matcher = new ProductMatcher(deps.matcherOptions ?? {});
    const candidates = persisted.map(toMatchCandidate);
    for (let index = 0; index < candidates.length - 1; index += 1) {
      const source = candidates[index];
      if (source === undefined) {
        continue;
      }
      allMatches.push(...matcher.match(source, candidates.slice(index + 1)));
    }
    if (allMatches.length > 0) {
      deps.matches.insertMany(allMatches);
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
    matches: allMatches,
    warnings,
    counts: {
      listings: persisted.length,
      observations: observationCount,
      reviews: uniqueReviews.length,
      evidence: allEvidence.length,
      matches: allMatches.length,
    },
  };
}
