import { computeHhiBreakdown } from './concentration.ts';
import { priceDistribution, type PriceDistribution } from './distribution.ts';
import { productSimilarityScore, tokenizeTitle } from './similarity.ts';

/**
 * Competition analysis engine (architecture §11.4).
 *
 * The engine answers "how crowded is this niche?" using only observable
 * listing data: listing counts, listed prices, review counts, seller
 * references, attributes and review text. It never derives or implies a sales
 * share — review counts are engagement, not transactions — so concentration is
 * explicitly labeled `review_concentration`.
 *
 * All rankings and outputs are deterministic: ties fall back to textual keys
 * and no locale-sensitive comparison is used.
 */

/** Number of products/sellers kept in the headline lists and top-N shares. */
export const TOP_N = 5;

const PRICE_BAND_COUNT = 5;
const MIN_COMMON_ATTRIBUTE_LISTINGS = 2;
const MAX_PRICE_GAP_OPPORTUNITIES = 2;
const MAX_ATTRIBUTE_GAP_OPPORTUNITIES = 3;
const MAX_THEME_GAP_OPPORTUNITIES = 3;
const MAX_FREQUENT_ATTRIBUTES = 40;
const SELLER_CONFIDENCE_WEIGHT = 0.2;
const PRICE_CONFIDENCE_WEIGHT = 0.4;
const REVIEW_CONFIDENCE_WEIGHT = 0.4;

export interface CompetitionListing {
  id?: string | undefined;
  platform?: string | undefined;
  externalId?: string | undefined;
  title: string;
  price?: { amount: number; currency?: string | undefined } | undefined;
  /** Observably reported review count for the listing. */
  reviewCount?: number | undefined;
  seller?: { externalId: string; name?: string | undefined } | undefined;
  attributes?: Record<string, unknown> | undefined;
}

export interface CompetitionReview {
  id?: string | undefined;
  listingId: string;
  content?: string | undefined;
}

export interface CompetitionInput {
  nicheId: string;
  listings: readonly CompetitionListing[];
  reviews?: readonly CompetitionReview[] | undefined;
  evidenceIds?: readonly string[] | undefined;
}

export interface CompetitionWarning {
  code: string;
  message: string;
}

export interface ConcentrationMetrics {
  /**
   * The observable volume behind the shares. Always review concentration.
   * Never rename this to "sales share" without transaction data.
   */
  basis: 'review_concentration';
  /** HHI on the 0–10,000 scale. */
  hhi: number;
  /** Number of listings included in the top-N share. */
  topN: number;
  /** Share of observable reviews held by the top N listings (0–1). */
  topShare: number;
  /** Total observable reviews across the analyzed listings. */
  reviewCount: number;
  /** Listings included in the concentration measurement. */
  listingCount: number;
  /** Whether the shares were rescaled because they did not sum to 1. */
  normalized: boolean;
  warnings: string[];
}

export interface CompetitionResult {
  nicheId: string;
  listingCount?: number;
  sellerCount?: number;
  priceDistribution: PriceDistribution;
  topProducts: string[];
  topSellers: string[];
  concentration?: ConcentrationMetrics | undefined;
  productSimilarity: number;
  differentiationOpportunities: string[];
  confidence: number;
  evidenceIds: string[];
  /** Additive diagnostics; not part of the §11.4 shape. */
  warnings: CompetitionWarning[];
}

interface PriceObservation {
  amount: number;
  currency: string;
  listingKey: string;
}

interface ListingVolume {
  count: number;
  observed: boolean;
}

const REVIEW_STOPWORDS = new Set([
  'a',
  'about',
  'after',
  'again',
  'all',
  'also',
  'am',
  'an',
  'and',
  'any',
  'are',
  'as',
  'at',
  'be',
  'because',
  'been',
  'before',
  'being',
  'both',
  'but',
  'buy',
  'bought',
  'by',
  'can',
  'could',
  'did',
  'do',
  'does',
  'doing',
  'done',
  'down',
  'each',
  'even',
  'for',
  'from',
  'get',
  'got',
  'had',
  'has',
  'have',
  'he',
  'her',
  'here',
  'him',
  'his',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'just',
  'like',
  'love',
  'made',
  'make',
  'many',
  'me',
  'more',
  'most',
  'much',
  'my',
  'no',
  'not',
  'of',
  'on',
  'one',
  'only',
  'or',
  'other',
  'our',
  'out',
  'over',
  'own',
  'really',
  'same',
  'she',
  'should',
  'so',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'to',
  'too',
  'two',
  'up',
  'us',
  'use',
  'used',
  'using',
  'very',
  'was',
  'we',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'why',
  'will',
  'with',
  'would',
  'you',
  'your',
]);

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function listingKey(listing: CompetitionListing, index: number): string {
  if (listing.id !== undefined && listing.id.length > 0) {
    return listing.id;
  }
  if (
    listing.platform !== undefined &&
    listing.platform.length > 0 &&
    listing.externalId !== undefined &&
    listing.externalId.length > 0
  ) {
    return `${listing.platform}:${listing.externalId}`;
  }
  if (listing.externalId !== undefined && listing.externalId.length > 0) {
    return listing.externalId;
  }
  return `listing#${index + 1}`;
}

function formatAmount(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function collectReviewRows(reviews: readonly CompetitionReview[]): Map<string, number> {
  const rows = new Map<string, number>();
  for (const review of reviews) {
    rows.set(review.listingId, (rows.get(review.listingId) ?? 0) + 1);
  }
  return rows;
}

function computeListingVolumes(
  listings: readonly CompetitionListing[],
  reviewRows: ReadonlyMap<string, number>,
): ListingVolume[] {
  return listings.map((listing) => {
    const declared = listing.reviewCount;
    if (declared !== undefined && Number.isFinite(declared) && declared >= 0) {
      return { count: Math.floor(declared), observed: true };
    }
    if (listing.id !== undefined) {
      const rows = reviewRows.get(listing.id) ?? 0;
      return { count: rows, observed: rows > 0 };
    }
    return { count: 0, observed: false };
  });
}

function collectPriceObservations(
  listings: readonly CompetitionListing[],
  keys: readonly string[],
): PriceObservation[] {
  const observations: PriceObservation[] = [];
  listings.forEach((listing, index) => {
    const amount = listing.price?.amount;
    if (amount === undefined || !Number.isFinite(amount) || amount < 0) {
      return;
    }
    const currency = listing.price?.currency?.toUpperCase() ?? 'UNKNOWN';
    observations.push({
      amount,
      currency,
      listingKey: keys[index] ?? `listing#${index + 1}`,
    });
  });
  return observations;
}

function dominantCurrency(observations: readonly PriceObservation[]): string | undefined {
  const counts = new Map<string, number>();
  for (const observation of observations) {
    counts.set(observation.currency, (counts.get(observation.currency) ?? 0) + 1);
  }

  let best: string | undefined;
  let bestCount = -1;
  for (const [currency, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== undefined && currency < best)) {
      best = currency;
      bestCount = count;
    }
  }
  return best;
}

function topKeys(
  items: readonly { key: string; volume: number; title: string }[],
  limit: number,
): string[] {
  return [...items]
    .sort((left, right) => {
      const volumeDiff = right.volume - left.volume;
      if (volumeDiff !== 0) {
        return volumeDiff;
      }
      const titleDiff = compareText(left.title, right.title);
      if (titleDiff !== 0) {
        return titleDiff;
      }
      return compareText(left.key, right.key);
    })
    .slice(0, limit)
    .map((item) => item.key);
}

function priceBandGapOpportunities(
  observations: readonly PriceObservation[],
  currency: string,
): string[] {
  if (observations.length < 2) {
    return [];
  }

  const amounts = observations.map((observation) => observation.amount);
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  const range = max - min;
  if (range <= 0) {
    return [];
  }

  const bandWidth = range / PRICE_BAND_COUNT;
  const counts = Array.from({ length: PRICE_BAND_COUNT }, () => 0);
  for (const amount of amounts) {
    const rawIndex = Math.floor((amount - min) / bandWidth);
    const index = Math.min(PRICE_BAND_COUNT - 1, Math.max(0, rawIndex));
    counts[index] = (counts[index] ?? 0) + 1;
  }

  const opportunities: string[] = [];
  for (let band = 0; band < PRICE_BAND_COUNT; band += 1) {
    if ((counts[band] ?? 0) > 0) {
      continue;
    }
    const low = Math.min(max, min + bandWidth * band);
    const high = band === PRICE_BAND_COUNT - 1 ? max : min + bandWidth * (band + 1);
    if (high <= low) {
      continue;
    }
    opportunities.push(
      `Price band ${currency} ${formatAmount(low)}-${formatAmount(high)} has no listings across ` +
        `${observations.length} priced listings (evidence: price observations; observed range ` +
        `${currency} ${formatAmount(min)}-${formatAmount(max)})`,
    );
    if (opportunities.length >= MAX_PRICE_GAP_OPPORTUNITIES) {
      break;
    }
  }

  return opportunities;
}

function attributeFacts(attributes: Record<string, unknown> | undefined): Set<string> {
  const facts = new Set<string>();
  if (attributes === undefined) {
    return facts;
  }

  const addValue = (key: string, value: unknown): void => {
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized.length > 0) {
        facts.add(`${key}=${normalized}`);
      }
      return;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      facts.add(`${key}=${String(value)}`);
    }
  };

  for (const [rawKey, rawValue] of Object.entries(attributes)) {
    const key = rawKey.trim().toLowerCase();
    if (key.length === 0) {
      continue;
    }
    if (Array.isArray(rawValue)) {
      for (const value of rawValue) {
        addValue(key, value);
      }
    } else {
      addValue(key, rawValue);
    }
  }

  return facts;
}

function attributeGapOpportunities(listings: readonly CompetitionListing[]): string[] {
  if (listings.length < MIN_COMMON_ATTRIBUTE_LISTINGS) {
    return [];
  }

  const factsByListing = listings.map((listing) => attributeFacts(listing.attributes));
  const frequencies = new Map<string, number>();
  for (const facts of factsByListing) {
    for (const fact of facts) {
      frequencies.set(fact, (frequencies.get(fact) ?? 0) + 1);
    }
  }

  const frequent = [...frequencies.entries()]
    .filter(([, count]) => count >= MIN_COMMON_ATTRIBUTE_LISTINGS)
    .sort((left, right) => {
      const countDiff = right[1] - left[1];
      return countDiff !== 0 ? countDiff : compareText(left[0], right[0]);
    })
    .slice(0, MAX_FREQUENT_ATTRIBUTES)
    .map(([fact]) => fact);

  if (frequent.length < 2) {
    return [];
  }

  const attributeName = (fact: string): string => fact.slice(0, fact.indexOf('='));
  const candidates: { left: string; right: string; score: number }[] = [];

  for (let left = 0; left < frequent.length; left += 1) {
    const leftFact = frequent[left];
    if (leftFact === undefined) {
      continue;
    }
    for (let right = left + 1; right < frequent.length; right += 1) {
      const rightFact = frequent[right];
      if (rightFact === undefined) {
        continue;
      }
      if (attributeName(leftFact) === attributeName(rightFact)) {
        continue;
      }
      const coOccurs = factsByListing.some((facts) => facts.has(leftFact) && facts.has(rightFact));
      if (coOccurs) {
        continue;
      }
      candidates.push({
        left: leftFact,
        right: rightFact,
        score: (frequencies.get(leftFact) ?? 0) + (frequencies.get(rightFact) ?? 0),
      });
    }
  }

  candidates.sort((left, right) => {
    const scoreDiff = right.score - left.score;
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    const leftDiff = compareText(left.left, right.left);
    return leftDiff !== 0 ? leftDiff : compareText(left.right, right.right);
  });

  return candidates.slice(0, MAX_ATTRIBUTE_GAP_OPPORTUNITIES).map((candidate) => {
    const leftCount = frequencies.get(candidate.left) ?? 0;
    const rightCount = frequencies.get(candidate.right) ?? 0;
    return (
      `Attribute combination "${candidate.left}" + "${candidate.right}" is offered by none of ` +
      `the ${listings.length} listings although both are common (evidence: "${candidate.left}" ` +
      `in ${leftCount} listings, "${candidate.right}" in ${rightCount} listings)`
    );
  });
}

function reviewThemeGapOpportunities(
  reviews: readonly CompetitionReview[],
  listings: readonly CompetitionListing[],
): string[] {
  if (reviews.length < 2) {
    return [];
  }

  const titleTokens = new Set<string>();
  for (const listing of listings) {
    for (const token of tokenizeTitle(listing.title)) {
      titleTokens.add(token);
    }
  }

  const themeCounts = new Map<string, number>();
  const themeListings = new Map<string, Set<string>>();
  for (const review of reviews) {
    const tokens = new Set(
      tokenizeTitle(review.content ?? '').filter((token) => !REVIEW_STOPWORDS.has(token)),
    );
    for (const token of tokens) {
      themeCounts.set(token, (themeCounts.get(token) ?? 0) + 1);
      const listingSet = themeListings.get(token) ?? new Set<string>();
      listingSet.add(review.listingId);
      themeListings.set(token, listingSet);
    }
  }

  const threshold = Math.max(2, Math.ceil(reviews.length * 0.2));
  const candidates = [...themeCounts.entries()]
    .filter(([token, count]) => count >= threshold && !titleTokens.has(token))
    .sort((left, right) => {
      const countDiff = right[1] - left[1];
      return countDiff !== 0 ? countDiff : compareText(left[0], right[0]);
    })
    .slice(0, MAX_THEME_GAP_OPPORTUNITIES);

  return candidates.map(([token, count]) => {
    const listingIds = [...(themeListings.get(token) ?? [])].sort(compareText);
    const shownIds = listingIds.slice(0, 3).join(', ');
    return (
      `Review theme "${token}" appears in ${count} of ${reviews.length} reviews but in no ` +
      `listing title (evidence: ${count} review observations; listings ${shownIds})`
    );
  });
}

/**
 * Deterministic competition analysis for one niche.
 *
 * `concentration` is only produced when observable review volume exists; an
 * absent value means the concentration question cannot be answered from the
 * supplied data, not that the market is unconcentrated.
 */
export function analyzeCompetition(input: CompetitionInput): CompetitionResult {
  const { nicheId, listings } = input;
  const reviews = input.reviews ?? [];
  const evidenceIds = [...new Set(input.evidenceIds ?? [])];
  const warnings: CompetitionWarning[] = [];

  const keys = listings.map((listing, index) => listingKey(listing, index));
  const reviewRows = collectReviewRows(reviews);
  const volumes = computeListingVolumes(listings, reviewRows);

  if (listings.length === 0) {
    warnings.push({
      code: 'empty-listings',
      message: 'no listings supplied; competition is unknown',
    });
  }

  const volumeItems = listings.map((listing, index) => ({
    key: keys[index] ?? `listing#${index + 1}`,
    volume: volumes[index]?.count ?? 0,
    title: listing.title,
  }));

  const topProducts = topKeys(volumeItems, TOP_N);

  const sellerTotals = new Map<string, number>();
  let listingsWithSeller = 0;
  listings.forEach((listing, index) => {
    const seller = listing.seller;
    if (seller === undefined) {
      return;
    }
    listingsWithSeller += 1;
    sellerTotals.set(
      seller.externalId,
      (sellerTotals.get(seller.externalId) ?? 0) + (volumes[index]?.count ?? 0),
    );
  });

  const topSellers = [...sellerTotals.entries()]
    .sort((left, right) => {
      const volumeDiff = right[1] - left[1];
      return volumeDiff !== 0 ? volumeDiff : compareText(left[0], right[0]);
    })
    .slice(0, TOP_N)
    .map(([sellerId]) => sellerId);

  const priceObservations = collectPriceObservations(listings, keys);
  const currency = dominantCurrency(priceObservations);

  if (listings.length > 0 && priceObservations.length === 0) {
    warnings.push({
      code: 'missing-prices',
      message: 'no valid listing prices; price distribution is unavailable',
    });
  }

  if (currency !== undefined) {
    const currencies = [
      ...new Set(priceObservations.map((observation) => observation.currency)),
    ].sort(compareText);
    if (currencies.length > 1) {
      warnings.push({
        code: 'mixed-currencies',
        message: `listings price in multiple currencies (${currencies.join(', ')}); price analysis uses ${currency}`,
      });
    }
  }

  const priceDistributionResult: PriceDistribution = {
    ...priceDistribution(
      priceObservations
        .filter((observation) => observation.currency === currency)
        .map((observation) => observation.amount),
    ),
    currency,
  };

  const reviewCount = volumes.reduce((sum, volume) => sum + volume.count, 0);
  let concentration: ConcentrationMetrics | undefined;
  if (listings.length > 0 && reviewCount > 0) {
    const breakdown = computeHhiBreakdown(volumes.map((volume) => volume.count / reviewCount));
    const topN = Math.min(TOP_N, listings.length);
    const topVolume = volumes
      .map((volume) => volume.count)
      .sort((left, right) => right - left)
      .slice(0, topN)
      .reduce((sum, count) => sum + count, 0);

    concentration = {
      basis: 'review_concentration',
      hhi: round(breakdown.hhi, 4),
      topN,
      topShare: round(topVolume / reviewCount, 6),
      reviewCount,
      listingCount: listings.length,
      normalized: breakdown.normalized,
      warnings: breakdown.warnings,
    };

    if (breakdown.normalized) {
      warnings.push({
        code: 'normalized-review-shares',
        message: breakdown.warnings.join('; '),
      });
    }
  } else if (listings.length > 0) {
    warnings.push({
      code: 'no-review-data',
      message: 'no observable review volume; concentration is unavailable',
    });
  }

  const differentiationOpportunities = [
    ...priceBandGapOpportunities(
      priceObservations.filter((observation) => observation.currency === currency),
      currency ?? 'UNKNOWN',
    ),
    ...attributeGapOpportunities(listings),
    ...reviewThemeGapOpportunities(reviews, listings),
  ];

  const listingCount = listings.length;
  const priceCoverage = listingCount === 0 ? 0 : priceObservations.length / listingCount;
  const reviewCoverage =
    listingCount === 0 ? 0 : volumes.filter((volume) => volume.observed).length / listingCount;
  const sellerCoverage = listingCount === 0 ? 0 : listingsWithSeller / listingCount;
  const confidence =
    listingCount === 0
      ? 0
      : clamp01(
          PRICE_CONFIDENCE_WEIGHT * priceCoverage +
            REVIEW_CONFIDENCE_WEIGHT * reviewCoverage +
            SELLER_CONFIDENCE_WEIGHT * sellerCoverage,
        );

  return {
    nicheId,
    listingCount,
    sellerCount: sellerTotals.size,
    priceDistribution: priceDistributionResult,
    topProducts,
    topSellers,
    concentration,
    productSimilarity: productSimilarityScore(listings.map((listing) => listing.title)),
    differentiationOpportunities,
    confidence: round(confidence, 4),
    evidenceIds,
    warnings,
  };
}
