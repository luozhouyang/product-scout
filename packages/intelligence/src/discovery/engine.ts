/**
 * Product discovery engine (spec §11.1).
 *
 * Groups comparable listings into niches, attaches the observed keyword and
 * trend evidence, and produces evidence-backed opportunity candidates. The
 * engine is fully deterministic: no randomness, no external calls, and no LLM
 * inference. When trend evidence is too thin the direction stays `unknown`
 * rather than guessing `rising`.
 */

import type { EvidenceReference } from '@product-intelligence/contracts';

import { clusterListings, normalizeTokens } from './clustering.ts';
import {
  classifyTrend,
  type TrendDirection,
  type TrendPoint,
} from './trend.ts';

export interface KeywordObservation {
  keyword: string;
  observedAt: string;
  value: number;
  evidenceId?: string;
  /** Optional 0–1 reliability of the source behind this observation. */
  sourceReliability?: number;
}

export interface DiscoveryTrendObservation extends TrendPoint {
  keyword: string;
  evidenceId?: string;
  /** Optional 0–1 reliability of the source behind this observation. */
  sourceReliability?: number;
}

export interface DiscoveryListing {
  id: string;
  title: string;
  /** Optional search keyword this listing was discovered through. */
  keyword?: string;
  reviewCount?: number;
  evidenceId?: string;
  /** Optional 0–1 reliability of the source behind this listing. */
  sourceReliability?: number;
}

export interface DiscoveryReview {
  id: string;
  listingId: string;
  rating?: number;
  content?: string;
  evidenceId?: string;
  /** Optional 0–1 reliability of the source behind this review. */
  sourceReliability?: number;
}

export interface DiscoveryOptions {
  /** Jaccard threshold for grouping listings. Defaults to 0.35. */
  similarityThreshold?: number;
  /** Minimum listings per niche. Values below 2 are raised to 2. */
  minClusterSize?: number;
  /** Maximum related product titles per result. Defaults to 12. */
  maxRelatedProducts?: number;
  /** Maximum keywords per result. Defaults to 8. */
  maxKeywords?: number;
}

export interface DiscoveryInput {
  keywordObservations?: readonly KeywordObservation[];
  trendObservations?: readonly DiscoveryTrendObservation[];
  listings?: readonly DiscoveryListing[];
  reviews?: readonly DiscoveryReview[];
  options?: DiscoveryOptions;
}

/** Result shape defined by spec §11.1. */
export interface DiscoveryResult {
  nicheId: string;
  nicheName: string;
  keywords: string[];
  relatedProducts: string[];
  trendDirection: TrendDirection;
  demandSignals: EvidenceReference[];
  opportunityHypothesis: string;
  confidence: number;
}

const DEFAULT_MIN_CLUSTER_SIZE = 2;
const DEFAULT_MAX_RELATED_PRODUCTS = 12;
const DEFAULT_MAX_KEYWORDS = 8;
const DEFAULT_SOURCE_RELIABILITY = 0.5;
const SAMPLE_SIZE_TARGET = 10;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function uniqueCaseInsensitive(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length === 0 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(trimmed);
  }
  return unique;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'niche'
  );
}

/**
 * A keyword belongs to a cluster when all of its normalized tokens are present
 * in the cluster, or when at least 75% of them are. The tolerant branch keeps
 * longer search phrases such as "botanical wall art print decor" attached to
 * a cluster without matching unrelated categories.
 */
function keywordMatchesCluster(
  clusterTokens: ReadonlySet<string>,
  keywordTokens: readonly string[],
): boolean {
  if (keywordTokens.length === 0) {
    return false;
  }

  let matches = 0;
  for (const token of keywordTokens) {
    if (clusterTokens.has(token)) {
      matches += 1;
    }
  }

  return matches === keywordTokens.length || matches / keywordTokens.length >= 0.75;
}

function averageReliability(values: readonly (number | undefined)[]): number {
  const defined = values
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    .map(clamp01);

  if (defined.length === 0) {
    return DEFAULT_SOURCE_RELIABILITY;
  }

  return defined.reduce((sum, value) => sum + value, 0) / defined.length;
}

interface ConfidenceInput {
  listingCount: number;
  listingsWithEvidence: number;
  reliabilityValues: readonly (number | undefined)[];
  trendPointCount: number;
}

/**
 * Confidence combines three observable factors from the brief: sample size,
 * source reliability, and evidence coverage. The trend factor only rewards a
 * series that was long enough to classify.
 */
function computeConfidence(input: ConfidenceInput): number {
  const sampleScore = Math.min(
    1,
    Math.log2(1 + input.listingCount) / Math.log2(1 + SAMPLE_SIZE_TARGET),
  );
  const coverageScore =
    input.listingCount === 0 ? 0 : input.listingsWithEvidence / input.listingCount;
  const reliabilityScore = averageReliability(input.reliabilityValues);
  const trendScore = input.trendPointCount >= 2 ? 1 : 0;

  const score =
    0.3 * sampleScore + 0.3 * coverageScore + 0.25 * reliabilityScore + 0.15 * trendScore;

  return roundToTwoDecimals(clamp01(score));
}

function hypothesisFor(nicheName: string, trendDirection: TrendDirection): string {
  switch (trendDirection) {
    case 'rising':
      return `Demand for "${nicheName}" is rising in the observed data; validate differentiation and price positioning before sourcing inventory.`;
    case 'declining':
      return `Demand for "${nicheName}" is declining in the observed data; avoid inventory-heavy commitments unless a differentiated angle is proven.`;
    case 'stable':
      return `Demand for "${nicheName}" is stable in the observed data; compete on differentiation, bundle design, and retail margin.`;
    case 'unknown':
      return `Trend evidence for "${nicheName}" is insufficient to classify; collect more observations before committing inventory.`;
  }
}

class DemandSignalCollector {
  private readonly signals: EvidenceReference[] = [];
  private readonly seen = new Set<string>();

  add(evidenceId: string | undefined, fieldPath: string, reliability?: number): void {
    if (!evidenceId || evidenceId.trim().length === 0) {
      return;
    }

    const key = `${evidenceId}|${fieldPath}`;
    if (this.seen.has(key)) {
      return;
    }
    this.seen.add(key);

    const reference: EvidenceReference = { evidenceId, fieldPath };
    if (typeof reliability === 'number' && Number.isFinite(reliability)) {
      reference.confidence = clamp01(reliability);
    }
    this.signals.push(reference);
  }

  toArray(): EvidenceReference[] {
    return [...this.signals];
  }

  get size(): number {
    return this.signals.length;
  }
}

/**
 * Discovers evidence-backed product opportunities from keyword, trend, listing
 * and review observations.
 *
 * Only clusters with at least two listings and at least one evidence reference
 * become results. This enforces the "isolated listings are not niches" and
 * "every demand signal references evidence" rules.
 */
export function discoverProductOpportunities(
  input: DiscoveryInput,
): DiscoveryResult[] {
  const listings = input.listings ?? [];
  const keywordObservations = input.keywordObservations ?? [];
  const trendObservations = input.trendObservations ?? [];
  const reviews = input.reviews ?? [];

  if (listings.length === 0) {
    return [];
  }

  const minClusterSize = Math.max(
    DEFAULT_MIN_CLUSTER_SIZE,
    input.options?.minClusterSize ?? DEFAULT_MIN_CLUSTER_SIZE,
  );
  const maxRelatedProducts = Math.max(
    1,
    input.options?.maxRelatedProducts ?? DEFAULT_MAX_RELATED_PRODUCTS,
  );
  const maxKeywords = Math.max(1, input.options?.maxKeywords ?? DEFAULT_MAX_KEYWORDS);

  const similarityThreshold = input.options?.similarityThreshold;
  const clusters = clusterListings(
    listings.map((listing) => ({ id: listing.id, title: listing.title })),
    {
      minClusterSize,
      ...(similarityThreshold === undefined ? {} : { threshold: similarityThreshold }),
    },
  );

  const listingsById = new Map(listings.map((listing) => [listing.id, listing]));
  const results: DiscoveryResult[] = [];
  const usedNicheIds = new Map<string, number>();

  for (const cluster of clusters) {
    const clusterListings = cluster.listingIds
      .map((listingId) => listingsById.get(listingId))
      .filter((listing): listing is DiscoveryListing => listing !== undefined);
    const clusterTokens = new Set(cluster.keywords);

    if (clusterListings.length < minClusterSize) {
      continue;
    }

    const matchedKeywords = keywordObservations.filter((observation) =>
      keywordMatchesCluster(clusterTokens, normalizeTokens(observation.keyword)),
    );
    const matchedTrends = trendObservations.filter((observation) =>
      keywordMatchesCluster(clusterTokens, normalizeTokens(observation.keyword)),
    );
    const clusterListingIds = new Set(clusterListings.map((listing) => listing.id));
    const matchedReviews = reviews.filter((review) => clusterListingIds.has(review.listingId));

    const demandSignals = new DemandSignalCollector();
    for (const listing of clusterListings) {
      demandSignals.add(listing.evidenceId, 'listing.title', listing.sourceReliability);
    }
    for (const review of matchedReviews) {
      demandSignals.add(review.evidenceId, 'review.content', review.sourceReliability);
    }
    for (const observation of matchedKeywords) {
      demandSignals.add(observation.evidenceId, 'keyword.value', observation.sourceReliability);
    }
    for (const observation of matchedTrends) {
      demandSignals.add(observation.evidenceId, 'trend.value', observation.sourceReliability);
    }

    // Without evidence there is no defensible demand signal, so no result.
    if (demandSignals.size === 0) {
      continue;
    }

    const valuesByTimestamp = new Map<string, number[]>();
    for (const observation of matchedTrends) {
      const values = valuesByTimestamp.get(observation.observedAt);
      if (values) {
        values.push(observation.value);
      } else {
        valuesByTimestamp.set(observation.observedAt, [observation.value]);
      }
    }

    const trendSeries: TrendPoint[] = [...valuesByTimestamp.entries()].map(
      ([observedAt, values]) => ({
        observedAt,
        value: values.reduce((sum, value) => sum + value, 0) / values.length,
      }),
    );
    const trendDirection = classifyTrend(trendSeries);

    const relatedProducts = uniqueCaseInsensitive(
      clusterListings.map((listing) => listing.title),
    ).slice(0, maxRelatedProducts);

    const explicitKeywords = uniqueCaseInsensitive(
      matchedKeywords.map((observation) => observation.keyword),
    );
    const keywords = uniqueCaseInsensitive([
      ...explicitKeywords,
      ...cluster.keywords,
    ]).slice(0, maxKeywords);

    const nicheName = cluster.label.length > 0 ? cluster.label : cluster.id;
    const baseNicheId = `niche:${slugify(nicheName)}`;
    const occurrence = (usedNicheIds.get(baseNicheId) ?? 0) + 1;
    usedNicheIds.set(baseNicheId, occurrence);

    const reliabilityValues: (number | undefined)[] = [
      ...clusterListings.map((listing) => listing.sourceReliability),
      ...matchedKeywords.map((observation) => observation.sourceReliability),
      ...matchedTrends.map((observation) => observation.sourceReliability),
      ...matchedReviews.map((review) => review.sourceReliability),
    ];

    results.push({
      nicheId: occurrence === 1 ? baseNicheId : `${baseNicheId}-${occurrence}`,
      nicheName,
      keywords,
      relatedProducts,
      trendDirection,
      demandSignals: demandSignals.toArray(),
      opportunityHypothesis: hypothesisFor(nicheName, trendDirection),
      confidence: computeConfidence({
        listingCount: clusterListings.length,
        listingsWithEvidence: clusterListings.filter((listing) => Boolean(listing.evidenceId))
          .length,
        reliabilityValues,
        trendPointCount: trendSeries.length,
      }),
    });
  }

  return results;
}
