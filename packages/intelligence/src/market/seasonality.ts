/**
 * Seasonality for the market validation engine (spec §11.3).
 *
 * Seasonality is only reported when the observations cover at least twelve
 * distinct calendar months. Anything shorter is a trend, not a seasonal
 * pattern, so `computeSeasonality` returns `undefined` and the engine records
 * a warning instead of inventing a shape.
 *
 * Input must also describe one comparable series: mixing `searchVolume` with
 * `trendIndex`, or mixing source types, would create a seasonal shape from a
 * unit change rather than a demand change. Mixed input is refused.
 *
 * Indexes use an observation-weighted overall average, so months with more
 * observations carry more weight and the twelve monthly indexes need not
 * average to exactly 1 when monthly sample counts are unequal.
 */

import { clamp01, confidenceForSample, dedupeIds } from './metrics.ts';

export interface SeasonalityObservation {
  observedAt: string;

  value: number;

  /** Source family (e.g. `third_party`); mixed families are refused. */
  sourceType?: string;

  /** Value family (e.g. `searchVolume` or `trendIndex`); mixed kinds are refused. */
  kind?: string;

  evidenceIds?: string[];
}

export interface MonthSeasonality {
  /** 1 = January … 12 = December (UTC). */
  month: number;

  average: number;

  /** Month average divided by the observation-weighted overall average. */
  index: number;

  sampleCount: number;
}

export interface SeasonalityResult {
  monthlyIndex: MonthSeasonality[];

  peakMonth: number;

  troughMonth: number;

  /**
   * Peak index divided by trough index. Omitted when the trough index is not
   * positive, because no finite amplitude exists.
   */
  amplitude?: number;

  sampleSize: number;

  monthsObserved: number;

  methodology: string;

  confidence: number;

  evidenceIds: string[];
}

/** Why `computeSeasonality` refused its input; lets callers warn accurately. */
export type SeasonalityFailure =
  | 'no_valid_observations'
  | 'mixed_value_kinds'
  | 'mixed_source_types'
  | 'insufficient_months'
  | 'non_positive_baseline';

export const MIN_SEASONALITY_MONTHS = 12;

/** Observations needed before a seasonal read is treated as fully sampled. */
const SUFFICIENT_SAMPLE = MIN_SEASONALITY_MONTHS * 2;

const UNKNOWN_GROUP = 'unknown';

interface CollectedSeasonality {
  byMonth: Map<number, number[]>;
  kinds: Set<string>;
  sourceTypes: Set<string>;
  evidenceIds: string[];
  sampleSize: number;
  overallAverage: number;
}

function collectSeasonality(observations: readonly SeasonalityObservation[]): CollectedSeasonality {
  const byMonth = new Map<number, number[]>();
  const kinds = new Set<string>();
  const sourceTypes = new Set<string>();
  const evidenceIds: string[] = [];
  let total = 0;
  let sampleSize = 0;

  for (const observation of observations) {
    // Negative values cannot contribute to a demand index.
    if (!Number.isFinite(observation.value) || observation.value < 0) {
      continue;
    }

    const timestamp = Date.parse(observation.observedAt);
    if (!Number.isFinite(timestamp)) {
      continue;
    }

    const month = new Date(timestamp).getUTCMonth() + 1;
    const bucket = byMonth.get(month);
    if (bucket === undefined) {
      byMonth.set(month, [observation.value]);
    } else {
      bucket.push(observation.value);
    }

    kinds.add(observation.kind ?? UNKNOWN_GROUP);
    sourceTypes.add(observation.sourceType ?? UNKNOWN_GROUP);
    evidenceIds.push(...(observation.evidenceIds ?? []));
    total += observation.value;
    sampleSize += 1;
  }

  return {
    byMonth,
    kinds,
    sourceTypes,
    evidenceIds,
    sampleSize,
    overallAverage: sampleSize > 0 ? total / sampleSize : 0,
  };
}

function failureOf(collected: CollectedSeasonality): SeasonalityFailure | undefined {
  if (collected.sampleSize === 0) {
    return 'no_valid_observations';
  }
  if (collected.kinds.size > 1) {
    return 'mixed_value_kinds';
  }
  if (collected.sourceTypes.size > 1) {
    return 'mixed_source_types';
  }
  if (collected.byMonth.size < MIN_SEASONALITY_MONTHS) {
    return 'insufficient_months';
  }
  if (!(collected.overallAverage > 0)) {
    return 'non_positive_baseline';
  }
  return undefined;
}

export function seasonalityFailureReason(
  observations: readonly SeasonalityObservation[],
): SeasonalityFailure | undefined {
  return failureOf(collectSeasonality(observations));
}

export function computeSeasonality(
  observations: readonly SeasonalityObservation[],
): SeasonalityResult | undefined {
  const collected = collectSeasonality(observations);
  if (failureOf(collected) !== undefined) {
    return undefined;
  }

  const months = [...collected.byMonth.keys()].sort((a, b) => a - b);
  const monthlyIndex: MonthSeasonality[] = months.map((month) => {
    const bucket = collected.byMonth.get(month) ?? [];
    const average = bucket.reduce((sum, value) => sum + value, 0) / bucket.length;
    return {
      month,
      average,
      index: average / collected.overallAverage,
      sampleCount: bucket.length,
    };
  });

  const peak = monthlyIndex.reduce((best, current) =>
    current.index > best.index ? current : best,
  );
  const trough = monthlyIndex.reduce((best, current) =>
    current.index < best.index ? current : best,
  );

  return {
    monthlyIndex,
    peakMonth: peak.month,
    troughMonth: trough.month,
    ...(trough.index > 0 ? { amplitude: peak.index / trough.index } : {}),
    sampleSize: collected.sampleSize,
    monthsObserved: months.length,
    methodology: `observation-weighted monthly average relative to the overall average (${collected.sampleSize} observations across ${months.length} months)`,
    confidence: clamp01(confidenceForSample(collected.sampleSize, SUFFICIENT_SAMPLE)),
    evidenceIds: dedupeIds(collected.evidenceIds),
  };
}
