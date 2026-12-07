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
 * Review volume comes from exactly one basis at a time:
 * - declared per-listing `reviewCount` values (a lifetime total), preferred; or
 * - supplied review rows (a sample), used only when no listing declares a
 *   count.
 *
 * The two scales are never mixed. When declared counts exist, row-only listings
 * are excluded from rankings and concentration and a `mixed-review-basis`
 * warning is emitted. Listings without an observation are never ranked as if
 * their volume were zero.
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
  /** Observably reported lifetime review count for the listing. */
  reviewCount?: number | undefined;
  seller?: { externalId: string; name?: string | undefined } | undefined;
  attributes?: Record<string, unknown> | undefined;
}

export interface CompetitionReview {
  /** Used to de-duplicate repeated rows; rows without an id are counted once. */
  id?: string | undefined;
  /**
   * Listing reference. Matched against the listing `id`, `externalId`,
   * `platform:externalId`, or the generated stable listing key. This makes the
   * canonical `NormalizedListing` shape (no `id`) work with review rows.
   */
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

/** Basis used for review volume across every ranking and concentration value. */
export type ReviewVolumeBasis = 'declared_review_count' | 'supplied_review_rows';

export interface ConcentrationMetrics {
  /**
   * The observable volume behind the shares. Always review concentration.
   * Never rename this to "sales share" without transaction data.
   */
  basis: 'review_concentration';
  /**
   * Which single review-volume basis was used. Declared counts and sampled
   * review rows are never mixed in one measurement.
   */
  volumeBasis: ReviewVolumeBasis;
  /** HHI on the 0–10,000 scale. */
  hhi: number;
  /** Number of observed listings included in the top-N share. */
  topN: number;
  /** Share of observable reviews held by the top N observed listings (0–1). */
  topShare: number;
  /** Total observable reviews across the observed listings. */
  reviewCount: number;
  /** Total listings supplied for the niche. */
  listingCount: number;
  /** Listings with an observable review volume on the selected basis. */
  observedListingCount: number;
  /** `observedListingCount / listingCount` (0–1). */
  reviewCoverage: number;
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
  /** Additive diagnostics; optional so the §11.4 shape is not required to grow. */
  warnings?: CompetitionWarning[] | undefined;
}

interface PriceObservation {
  amount: number;
  /** Normalized ISO-4217 code, or undefined when the listing omits one. */
  currency: string | undefined;
}

interface ListingVolume {
  count: number;
  /** Whether this listing has a volume on the selected basis (0 is observed). */
  observed: boolean;
}

interface RawVolume {
  declared: number | undefined;
  rows: number;
}

interface ReviewRows {
  /** Review-row counts per listing index. */
  counts: number[];
  /** Rows that resolved to a supplied listing. */
  linked: CompetitionReview[];
  unmatched: number;
}

interface ReviewAliases {
  byAlias: Map<string, number>;
  ambiguous: string[];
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

/**
 * Seller identity includes the platform when known so the same external seller
 * id on two marketplaces does not collapse into one seller.
 */
function sellerIdentity(listing: CompetitionListing): string {
  const externalId = listing.seller?.externalId ?? '';
  const platform = listing.platform?.trim();
  return platform !== undefined && platform.length > 0 ? `${platform}:${externalId}` : externalId;
}

function formatAmount(value: number): string {
  return String(Number(value.toFixed(2)));
}

function currencyPrefix(currency: string | undefined): string {
  return currency === undefined ? '' : `${currency} `;
}

/**
 * Removes duplicate review rows by id. Rows without an id cannot be proven
 * unique and are kept as supplied.
 */
function dedupeReviews(reviews: readonly CompetitionReview[]): {
  reviews: CompetitionReview[];
  duplicateCount: number;
} {
  const seen = new Set<string>();
  const unique: CompetitionReview[] = [];
  let duplicateCount = 0;

  for (const review of reviews) {
    if (review.id !== undefined && review.id.length > 0) {
      if (seen.has(review.id)) {
        duplicateCount += 1;
        continue;
      }
      seen.add(review.id);
    }
    unique.push(review);
  }

  return { reviews: unique, duplicateCount };
}

/**
 * Resolves review `listingId` values to listing indexes. A normalized listing
 * has no `id`, so review rows commonly reference `platform:externalId` or just
 * the external id; all stable aliases are accepted. Identifiers that match more
 * than one listing are ambiguous and deliberately left unmatched.
 */
function buildReviewAliases(
  listings: readonly CompetitionListing[],
  keys: readonly string[],
): ReviewAliases {
  const byAlias = new Map<string, number>();
  const ambiguous = new Set<string>();

  listings.forEach((listing, index) => {
    const candidates = new Set<string>();
    if (listing.id !== undefined && listing.id.length > 0) {
      candidates.add(listing.id);
    }
    if (listing.externalId !== undefined && listing.externalId.length > 0) {
      candidates.add(listing.externalId);
      if (listing.platform !== undefined && listing.platform.length > 0) {
        candidates.add(`${listing.platform}:${listing.externalId}`);
      }
    }
    const key = keys[index];
    if (key !== undefined) {
      candidates.add(key);
    }

    for (const alias of candidates) {
      const existing = byAlias.get(alias);
      if (existing === undefined) {
        byAlias.set(alias, index);
      } else if (existing !== index) {
        ambiguous.add(alias);
      }
    }
  });

  for (const alias of ambiguous) {
    byAlias.delete(alias);
  }

  return { byAlias, ambiguous: [...ambiguous].sort(compareText) };
}

function collectReviewRows(
  reviews: readonly CompetitionReview[],
  aliases: ReadonlyMap<string, number>,
  listingCount: number,
): ReviewRows {
  const counts = Array.from({ length: listingCount }, () => 0);
  const linked: CompetitionReview[] = [];
  let unmatched = 0;

  for (const review of reviews) {
    const index = aliases.get(review.listingId);
    if (index === undefined) {
      unmatched += 1;
      continue;
    }
    counts[index] = (counts[index] ?? 0) + 1;
    linked.push(review);
  }

  return { counts, linked, unmatched };
}

function declaredReviewCount(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.floor(value);
}

function resolveVolumes(
  rawVolumes: readonly RawVolume[],
  warnings: CompetitionWarning[],
): {
  volumes: ListingVolume[];
  basis: ReviewVolumeBasis | undefined;
} {
  const hasDeclared = rawVolumes.some((volume) => volume.declared !== undefined);
  const rowOnlyWithRows = rawVolumes.filter(
    (volume) => volume.declared === undefined && volume.rows > 0,
  ).length;
  const hasRows = rawVolumes.some((volume) => volume.rows > 0);

  if (hasDeclared) {
    if (rowOnlyWithRows > 0) {
      warnings.push({
        code: 'mixed-review-basis',
        message:
          `${rowOnlyWithRows} listing(s) report only supplied review rows while declared review ` +
          'counts are available; concentration uses declared counts and excludes row-only listings',
      });
    }
    return {
      basis: 'declared_review_count',
      volumes: rawVolumes.map((volume) =>
        volume.declared === undefined
          ? { count: 0, observed: false }
          : { count: volume.declared, observed: true },
      ),
    };
  }

  if (hasRows) {
    return {
      basis: 'supplied_review_rows',
      volumes: rawVolumes.map((volume) =>
        volume.rows > 0 ? { count: volume.rows, observed: true } : { count: 0, observed: false },
      ),
    };
  }

  return {
    basis: undefined,
    volumes: rawVolumes.map(() => ({ count: 0, observed: false })),
  };
}

function collectPriceObservations(listings: readonly CompetitionListing[]): PriceObservation[] {
  const observations: PriceObservation[] = [];
  for (const listing of listings) {
    const amount = listing.price?.amount;
    if (amount === undefined || !Number.isFinite(amount) || amount < 0) {
      continue;
    }
    const rawCurrency = listing.price?.currency?.trim().toUpperCase();
    observations.push({
      amount,
      currency: rawCurrency !== undefined && rawCurrency.length > 0 ? rawCurrency : undefined,
    });
  }
  return observations;
}

function dominantCurrency(observations: readonly PriceObservation[]): string | undefined {
  const counts = new Map<string, number>();
  for (const observation of observations) {
    if (observation.currency === undefined) {
      continue;
    }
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
  currency: string | undefined,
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

  const prefix = currencyPrefix(currency);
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
      `Price band ${prefix}${formatAmount(low)}-${formatAmount(high)} has no listings across ` +
        `${observations.length} priced listings (evidence: price observations; observed range ` +
        `${prefix}${formatAmount(min)}-${formatAmount(max)})`,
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
 * `concentration` is produced only when observable review volume exists. Its
 * `observedListingCount` and `reviewCoverage` state how much of the listing set
 * the measurement covers; an absent value means the concentration question
 * cannot be answered from the supplied data, not that the market is
 * unconcentrated.
 */
export function analyzeCompetition(input: CompetitionInput): CompetitionResult {
  const { nicheId, listings } = input;
  const evidenceIds = [...new Set(input.evidenceIds ?? [])];
  const warnings: CompetitionWarning[] = [];

  const deduped = dedupeReviews(input.reviews ?? []);
  const reviews = deduped.reviews;
  if (deduped.duplicateCount > 0) {
    warnings.push({
      code: 'duplicate-review-rows',
      message: `${deduped.duplicateCount} duplicate review row(s) removed by review id`,
    });
  }

  const keys = listings.map((listing, index) => listingKey(listing, index));
  const aliases = buildReviewAliases(listings, keys);
  if (aliases.ambiguous.length > 0) {
    warnings.push({
      code: 'ambiguous-review-links',
      message:
        `review rows reference ambiguous listing identifiers (${aliases.ambiguous.join(', ')}); ` +
        'those rows are ignored',
    });
  }

  const reviewRows = collectReviewRows(reviews, aliases.byAlias, listings.length);
  if (reviewRows.unmatched > 0) {
    warnings.push({
      code: 'unlinked-review-rows',
      message:
        `${reviewRows.unmatched} of ${reviews.length} review rows reference unknown listings ` +
        'and were ignored',
    });
  }

  if (listings.length === 0) {
    warnings.push({
      code: 'empty-listings',
      message: 'no listings supplied; competition is unknown',
    });
  }

  const rawVolumes: RawVolume[] = listings.map((listing, index) => ({
    declared: declaredReviewCount(listing.reviewCount),
    rows: reviewRows.counts[index] ?? 0,
  }));
  const resolved = resolveVolumes(rawVolumes, warnings);
  const volumes = resolved.volumes;
  const volumeBasis = resolved.basis;
  const observedVolumes = volumes.filter((volume) => volume.observed);
  const observedListingCount = observedVolumes.length;
  const reviewCount = observedVolumes.reduce((sum, volume) => sum + volume.count, 0);

  const volumeItems = listings
    .map((listing, index) => ({
      key: keys[index] ?? `listing#${index + 1}`,
      volume: volumes[index]?.count ?? 0,
      title: listing.title,
      observed: volumes[index]?.observed ?? false,
    }))
    .filter((item) => item.observed);

  const topProducts = topKeys(volumeItems, TOP_N);

  const allSellerIds = new Set<string>();
  const sellerTotals = new Map<string, number>();
  let listingsWithSeller = 0;
  listings.forEach((listing, index) => {
    if (listing.seller === undefined) {
      return;
    }
    listingsWithSeller += 1;
    allSellerIds.add(sellerIdentity(listing));

    if (volumes[index]?.observed !== true) {
      return;
    }
    const identity = sellerIdentity(listing);
    sellerTotals.set(identity, (sellerTotals.get(identity) ?? 0) + (volumes[index]?.count ?? 0));
  });

  const topSellers = [...sellerTotals.entries()]
    .sort((left, right) => {
      const volumeDiff = right[1] - left[1];
      return volumeDiff !== 0 ? volumeDiff : compareText(left[0], right[0]);
    })
    .slice(0, TOP_N)
    .map(([sellerId]) => sellerId);

  const priceObservations = collectPriceObservations(listings);
  const knownCurrencies = [
    ...new Set(
      priceObservations
        .map((observation) => observation.currency)
        .filter((currency): currency is string => currency !== undefined),
    ),
  ].sort(compareText);

  let analysisCurrency: string | undefined;
  let analysisPrices: PriceObservation[];
  if (knownCurrencies.length === 0) {
    analysisCurrency = undefined;
    analysisPrices = priceObservations;
    if (priceObservations.length > 0) {
      warnings.push({
        code: 'missing-currency',
        message:
          'no listing prices declare a currency; amounts are compared without a currency label',
      });
    }
  } else {
    analysisCurrency = dominantCurrency(priceObservations);
    analysisPrices = priceObservations.filter(
      (observation) => observation.currency === analysisCurrency,
    );

    const withoutCurrency = priceObservations.filter(
      (observation) => observation.currency === undefined,
    ).length;
    if (withoutCurrency > 0) {
      warnings.push({
        code: 'missing-currency',
        message: `${withoutCurrency} price(s) without a currency were excluded from price analysis`,
      });
    }

    if (knownCurrencies.length > 1) {
      warnings.push({
        code: 'mixed-currencies',
        message:
          `listings price in multiple currencies (${knownCurrencies.join(', ')}); ` +
          `price analysis uses ${analysisCurrency ?? 'none'}`,
      });
    }
  }

  if (listings.length > 0 && priceObservations.length === 0) {
    warnings.push({
      code: 'missing-prices',
      message: 'no valid listing prices; price distribution is unavailable',
    });
  }

  const priceDistributionResult: PriceDistribution = {
    ...priceDistribution(analysisPrices.map((observation) => observation.amount)),
    currency: analysisCurrency,
  };

  let concentration: ConcentrationMetrics | undefined;
  if (listings.length > 0 && reviewCount > 0 && volumeBasis !== undefined) {
    const counts = observedVolumes.map((volume) => volume.count);
    const breakdown = computeHhiBreakdown(counts.map((count) => count / reviewCount));
    const topN = Math.min(TOP_N, observedListingCount);
    const topVolume = [...counts]
      .sort((left, right) => right - left)
      .slice(0, topN)
      .reduce((sum, count) => sum + count, 0);

    concentration = {
      basis: 'review_concentration',
      volumeBasis,
      hhi: round(breakdown.hhi, 4),
      topN,
      topShare: round(topVolume / reviewCount, 6),
      reviewCount,
      listingCount: listings.length,
      observedListingCount,
      reviewCoverage: round(observedListingCount / listings.length, 6),
      normalized: breakdown.normalized,
      warnings: breakdown.warnings,
    };

    if (breakdown.normalized) {
      warnings.push({
        code: 'normalized-review-shares',
        message: breakdown.warnings.join('; '),
      });
    }

    if (observedListingCount < listings.length) {
      warnings.push({
        code: 'partial-review-data',
        message:
          `review volume observed for ${observedListingCount} of ${listings.length} listings; ` +
          'concentration covers only the observed listings',
      });
    }
  } else if (listings.length > 0) {
    warnings.push({
      code: 'no-review-data',
      message: 'no observable review volume; concentration and top lists are unavailable',
    });
  }

  const differentiationOpportunities = [
    ...priceBandGapOpportunities(analysisPrices, analysisCurrency),
    ...attributeGapOpportunities(listings),
    ...reviewThemeGapOpportunities(reviewRows.linked, listings),
  ];

  const listingCount = listings.length;
  const priceCoverage = listingCount === 0 ? 0 : priceObservations.length / listingCount;
  const reviewCoverage = listingCount === 0 ? 0 : observedListingCount / listingCount;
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
    sellerCount: allSellerIds.size,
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
