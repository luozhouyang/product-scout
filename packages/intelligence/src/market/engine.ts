/**
 * Market validation engine (spec §11.3): "how well does it sell?".
 *
 * Every metric is derived independently from the observations that support it.
 * When a source is absent the metric is omitted and a warning explains why;
 * complete listing data never improves the credibility of sales estimates.
 */

import {
  buildMetricValue,
  clamp01,
  confidenceForSample,
  dedupeIds,
  median,
  quantile,
  type MetricValue,
} from './metrics.ts';
import {
  computeSeasonality,
  MIN_SEASONALITY_MONTHS,
  type SeasonalityResult,
} from './seasonality.ts';

export type { MetricValue } from './metrics.ts';
export type { MonthSeasonality, SeasonalityObservation, SeasonalityResult } from './seasonality.ts';

export interface MarketListingObservation {
  reviewCount?: number;

  price?: number;

  evidenceIds?: string[];
}

export interface KeywordObservationInput {
  keywordId?: string;

  observedAt: string;

  searchVolume?: number;

  trendIndex?: number;

  sourceType?: string;

  evidenceIds?: string[];
}

export interface SalesEstimateInput {
  /** Estimated units sold during the period. */
  unitsSold?: number;

  /** Estimated revenue during the period, in `currency`. */
  revenue?: number;

  /** Required before an estimate is reported; free text describing the model. */
  methodology?: string;

  confidence?: number;

  sourceType?: string;

  evidenceIds?: string[];
}

export interface MarketValidationInput {
  nicheId: string;

  market: string;

  period: {
    start: string;
    end: string;
  };

  listings: MarketListingObservation[];

  keywordObservations: KeywordObservationInput[];

  salesEstimates: SalesEstimateInput[];

  evidenceIds: string[];

  /** ISO 4217 code; absent means the price unit stays generic. */
  currency?: string;
}

export interface PriceDistribution {
  currency: string;

  sampleSize: number;

  min: number;

  max: number;

  median: number;

  p25: number;

  p75: number;

  sourceType: string;

  methodology: string;

  confidence: number;

  evidenceIds: string[];
}

/** `insufficient_data` means no metric could be computed at all. */
export type MarketDataStatus = 'ok' | 'partial' | 'insufficient_data';

export interface MarketMetrics {
  nicheId: string;

  market: string;

  period: {
    start: string;
    end: string;
  };

  searchDemand?: MetricValue;

  listingCount?: MetricValue;

  estimatedSales?: MetricValue;

  estimatedRevenue?: MetricValue;

  growthRate?: MetricValue;

  seasonality?: SeasonalityResult;

  confidence: number;

  // Extensions required to compute and explain the spec §11.3 metrics.
  reviewCount?: MetricValue;

  priceDistribution?: PriceDistribution;

  medianPrice?: MetricValue;

  status: MarketDataStatus;

  warnings: string[];
}

/** Overall confidence never reaches certainty from a single source family. */
const MAX_OVERALL_CONFIDENCE = 0.95;

/** Estimates are allowed a little more confidence than raw observations. */
const MAX_ESTIMATE_CONFIDENCE = 0.95;

function sourceTypeOf(observations: readonly { sourceType?: string }[]): string {
  const types = dedupeIds(
    observations.flatMap((observation) =>
      observation.sourceType === undefined ? [] : [observation.sourceType],
    ),
  );

  return types.length === 1 ? (types[0] ?? 'estimated') : 'estimated';
}

function latestSearchVolumeByKeyword(
  observations: readonly KeywordObservationInput[],
): Map<string, number> {
  const latest = new Map<string, { value: number; observedAt: number }>();

  observations.forEach((observation, index) => {
    if (
      observation.searchVolume === undefined ||
      !Number.isFinite(observation.searchVolume) ||
      observation.searchVolume < 0
    ) {
      return;
    }

    const key = observation.keywordId ?? `unidentified-keyword-${index}`;
    const observedAt = Date.parse(observation.observedAt);
    const current = latest.get(key);

    if (
      current === undefined ||
      !Number.isFinite(current.observedAt) ||
      observedAt > current.observedAt
    ) {
      latest.set(key, { value: observation.searchVolume, observedAt });
    }
  });

  const result = new Map<string, number>();
  for (const [key, entry] of latest) {
    result.set(key, entry.value);
  }
  return result;
}

function observationValue(observation: KeywordObservationInput): number | undefined {
  if (observation.searchVolume !== undefined && Number.isFinite(observation.searchVolume)) {
    return observation.searchVolume;
  }
  if (observation.trendIndex !== undefined && Number.isFinite(observation.trendIndex)) {
    return observation.trendIndex;
  }
  return undefined;
}

function demandByTimestamp(observations: readonly KeywordObservationInput[]): {
  points: { timestamp: number; observedAt: string; value: number }[];
  evidenceIds: string[];
} {
  const buckets = new Map<number, { observedAt: string; value: number }>();
  const evidenceIds: string[] = [];

  for (const observation of observations) {
    const value = observationValue(observation);
    if (value === undefined) {
      continue;
    }

    const timestamp = Date.parse(observation.observedAt);
    if (!Number.isFinite(timestamp)) {
      continue;
    }

    const bucket = buckets.get(timestamp);
    if (bucket === undefined) {
      buckets.set(timestamp, { observedAt: observation.observedAt, value });
    } else {
      bucket.value += value;
    }

    evidenceIds.push(...(observation.evidenceIds ?? []));
  }

  const points = [...buckets.entries()]
    .map(([timestamp, bucket]) => ({ timestamp, ...bucket }))
    .sort((a, b) => a.timestamp - b.timestamp);

  return { points, evidenceIds };
}

function estimateSources(estimates: readonly SalesEstimateInput[]): string {
  const methods = dedupeIds(
    estimates.flatMap((estimate) =>
      estimate.methodology === undefined ? [] : [estimate.methodology.trim()],
    ),
  );
  return methods.join('; ');
}

function buildSalesMetric(
  candidates: readonly SalesEstimateInput[],
  input: {
    read: (estimate: SalesEstimateInput) => number | undefined;
    unit: string;
  },
): MetricValue | undefined {
  const usable: { value: number; estimate: SalesEstimateInput }[] = [];
  for (const estimate of candidates) {
    const value = input.read(estimate);
    if (value !== undefined && Number.isFinite(value) && value >= 0) {
      usable.push({ value, estimate });
    }
  }

  if (usable.length === 0) {
    return undefined;
  }

  const values = usable.map((entry) => entry.value);
  const value = median(values);
  if (value === undefined) {
    return undefined;
  }

  const confidences = usable.map((entry) => clamp01(entry.estimate.confidence ?? 0.5));
  const confidence = Math.min(MAX_ESTIMATE_CONFIDENCE, ...confidences);
  const methodology = `median of ${usable.length} estimate${usable.length === 1 ? '' : 's'}; ${estimateSources(usable.map((entry) => entry.estimate))}`;

  return buildMetricValue({
    value,
    unit: input.unit,
    sourceType: sourceTypeOf(usable.map((entry) => entry.estimate)),
    methodology,
    confidence,
    evidenceIds: usable.flatMap((entry) => entry.estimate.evidenceIds ?? []),
  });
}

export function validateMarket(input: MarketValidationInput): MarketMetrics {
  const warnings: string[] = [];
  const currency = input.currency?.trim();

  const metrics: Partial<
    Omit<MarketMetrics, 'nicheId' | 'market' | 'period' | 'confidence' | 'status' | 'warnings'>
  > = {};

  const observationEvidence = input.keywordObservations.flatMap(
    (observation) => observation.evidenceIds ?? [],
  );

  // --- Search demand: latest volume per keyword, summed. --------------------
  const latestVolumes = latestSearchVolumeByKeyword(input.keywordObservations);
  if (latestVolumes.size === 0) {
    warnings.push('search demand unavailable: no keyword search volume observations');
  } else {
    const total = [...latestVolumes.values()].reduce((sum, value) => sum + value, 0);
    metrics.searchDemand = buildMetricValue({
      value: total,
      unit: 'searches',
      sourceType: sourceTypeOf(input.keywordObservations),
      methodology: `latest search volume per keyword summed across ${latestVolumes.size} keyword${latestVolumes.size === 1 ? '' : 's'}`,
      confidence: confidenceForSample(latestVolumes.size, 3),
      evidenceIds: observationEvidence,
    });
  }

  // --- Growth: first/last time point, requiring two observations. -----------
  const demand = demandByTimestamp(input.keywordObservations);
  if (demand.points.length < 2) {
    warnings.push('growth rate requires at least two time points');
  } else {
    const first = demand.points[0];
    const last = demand.points[demand.points.length - 1];
    if (first === undefined || last === undefined) {
      warnings.push('growth rate requires at least two time points');
    } else if (first.value === 0) {
      warnings.push('growth rate undefined: zero baseline');
    } else {
      const growth = (last.value - first.value) / Math.abs(first.value);
      metrics.growthRate = buildMetricValue({
        value: growth,
        unit: 'ratio',
        sourceType: sourceTypeOf(input.keywordObservations),
        methodology: `first-to-last relative change over ${demand.points.length} time points`,
        confidence: confidenceForSample(demand.points.length, 6),
        evidenceIds: demand.evidenceIds,
      });
    }
  }

  // --- Seasonality: needs a full year of distinct months. -------------------
  const seasonality = computeSeasonality(
    input.keywordObservations.flatMap((observation) => {
      const value = observationValue(observation);
      if (value === undefined) {
        return [];
      }
      return [
        {
          observedAt: observation.observedAt,
          value,
          ...(observation.evidenceIds === undefined
            ? {}
            : { evidenceIds: observation.evidenceIds }),
        },
      ];
    }),
  );

  if (seasonality === undefined) {
    warnings.push(`seasonality requires at least ${MIN_SEASONALITY_MONTHS} months of observations`);
  } else {
    metrics.seasonality = seasonality;
  }

  // --- Supply: listing count, reviews and prices from observed pages. -------
  const listings = input.listings;
  const listingEvidence = dedupeIds([
    ...input.evidenceIds,
    ...listings.flatMap((listing) => listing.evidenceIds ?? []),
  ]);

  if (listings.length === 0) {
    warnings.push('listing count unavailable: no observed listings');
  } else {
    metrics.listingCount = buildMetricValue({
      value: listings.length,
      unit: 'listings',
      sourceType: 'marketplace',
      methodology: 'observed listing pages de-duplicated by listing id',
      confidence: confidenceForSample(listings.length, 10),
      evidenceIds: listingEvidence,
    });
  }

  const reviewCounts = listings.flatMap((listing) =>
    listing.reviewCount === undefined || !Number.isFinite(listing.reviewCount)
      ? []
      : [listing.reviewCount],
  );
  if (reviewCounts.length === 0) {
    warnings.push('review count unavailable: no observed listing review counts');
  } else {
    metrics.reviewCount = buildMetricValue({
      value: reviewCounts.reduce((sum, count) => sum + count, 0),
      unit: 'reviews',
      sourceType: 'marketplace',
      methodology: `sum of review counts across ${reviewCounts.length} observed listings`,
      confidence: confidenceForSample(reviewCounts.length, 10),
      evidenceIds: listingEvidence,
    });
  }

  const prices = listings.flatMap((listing) =>
    listing.price === undefined || !Number.isFinite(listing.price) || listing.price < 0
      ? []
      : [listing.price],
  );
  if (prices.length === 0) {
    warnings.push('price metrics unavailable: no observed listing prices');
  } else {
    const priceUnit = currency === undefined || currency.length === 0 ? 'currency' : currency;
    if (priceUnit === 'currency') {
      warnings.push('currency unknown for price metrics');
    }

    const medianPrice = median(prices);
    const p25 = quantile(prices, 0.25);
    const p75 = quantile(prices, 0.75);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    if (medianPrice === undefined || p25 === undefined || p75 === undefined) {
      warnings.push('price metrics unavailable: no observed listing prices');
    } else {
      const confidence = confidenceForSample(prices.length, 10);
      metrics.priceDistribution = {
        currency: priceUnit,
        sampleSize: prices.length,
        min: minPrice,
        max: maxPrice,
        median: medianPrice,
        p25,
        p75,
        sourceType: 'marketplace',
        methodology: `observed listing prices (${prices.length} listings), R-7 quantiles`,
        confidence,
        evidenceIds: listingEvidence,
      };
      metrics.medianPrice = buildMetricValue({
        value: medianPrice,
        unit: priceUnit,
        sourceType: 'marketplace',
        methodology: `median of ${prices.length} observed listing prices`,
        confidence,
        evidenceIds: listingEvidence,
      });
    }
  }

  // --- Sales and revenue: only sourced estimates with a methodology. --------
  const sourcedEstimates = input.salesEstimates.filter(
    (estimate) => estimate.methodology !== undefined && estimate.methodology.trim().length > 0,
  );
  if (sourcedEstimates.length < input.salesEstimates.length) {
    warnings.push('sales estimate without methodology ignored');
  }

  const estimatedSales = buildSalesMetric(sourcedEstimates, {
    read: (estimate) => estimate.unitsSold,
    unit: 'units',
  });
  if (estimatedSales === undefined) {
    warnings.push('estimated sales unavailable: no sourced sales estimate with methodology');
  } else {
    metrics.estimatedSales = estimatedSales;
  }

  const estimatedRevenue = buildSalesMetric(sourcedEstimates, {
    read: (estimate) => estimate.revenue,
    unit: currency === undefined || currency.length === 0 ? 'currency' : currency,
  });
  if (estimatedRevenue === undefined) {
    warnings.push('estimated revenue unavailable: no sourced revenue estimate with methodology');
  } else {
    metrics.estimatedRevenue = estimatedRevenue;
  }

  // --- Overall confidence: weighted means of present metrics only. ---------
  const contributions: { confidence: number; weight: number }[] = [];
  const add = (metric: MetricValue | undefined, weight: number): void => {
    if (metric !== undefined) {
      contributions.push({ confidence: metric.confidence, weight });
    }
  };

  add(metrics.searchDemand, 1);
  add(metrics.listingCount, 1);
  add(metrics.reviewCount, 1);
  add(metrics.medianPrice, 1);
  add(metrics.estimatedSales, 3);
  add(metrics.estimatedRevenue, 3);
  add(metrics.growthRate, 1);
  if (metrics.seasonality !== undefined) {
    contributions.push({ confidence: metrics.seasonality.confidence, weight: 1 });
  }

  let confidence = 0;
  if (contributions.length > 0) {
    const weighted = contributions.reduce(
      (sum, contribution) => sum + contribution.confidence * contribution.weight,
      0,
    );
    const totalWeight = contributions.reduce((sum, contribution) => sum + contribution.weight, 0);
    confidence = clamp01(weighted / totalWeight);
    confidence = Math.min(MAX_OVERALL_CONFIDENCE, confidence);
  }

  const status: MarketDataStatus =
    contributions.length === 0 ? 'insufficient_data' : warnings.length > 0 ? 'partial' : 'ok';

  return {
    nicheId: input.nicheId,
    market: input.market,
    period: { start: input.period.start, end: input.period.end },
    ...metrics,
    confidence,
    status,
    warnings,
  };
}
