/**
 * Seasonality for the market validation engine (spec §11.3).
 *
 * Seasonality is only reported when the observations cover at least twelve
 * distinct calendar months. Anything shorter is a trend, not a seasonal
 * pattern, so `computeSeasonality` returns `undefined` and the engine records
 * a warning instead of inventing a shape.
 */

import { clamp01, confidenceForSample } from './metrics.ts';

export interface SeasonalityObservation {
  observedAt: string;

  value: number;

  evidenceIds?: string[];
}

export interface MonthSeasonality {
  /** 1 = January … 12 = December (UTC). */
  month: number;

  average: number;

  /** Month average divided by the overall average; 1 means an average month. */
  index: number;

  sampleCount: number;
}

export interface SeasonalityResult {
  monthlyIndex: MonthSeasonality[];

  peakMonth: number;

  troughMonth: number;

  /** Peak index divided by trough index. */
  amplitude: number;

  sampleSize: number;

  monthsObserved: number;

  methodology: string;

  confidence: number;
}

export const MIN_SEASONALITY_MONTHS = 12;

/** Observations needed before a seasonal read is treated as fully sampled. */
const SUFFICIENT_SAMPLE = MIN_SEASONALITY_MONTHS * 2;

export function computeSeasonality(
  observations: readonly SeasonalityObservation[],
): SeasonalityResult | undefined {
  const byMonth = new Map<number, number[]>();

  for (const observation of observations) {
    if (!Number.isFinite(observation.value)) {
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
  }

  if (byMonth.size < MIN_SEASONALITY_MONTHS) {
    return undefined;
  }

  let total = 0;
  let sampleSize = 0;
  for (const bucket of byMonth.values()) {
    for (const value of bucket) {
      total += value;
      sampleSize += 1;
    }
  }

  if (!(sampleSize > 0)) {
    return undefined;
  }

  const overallAverage = total / sampleSize;
  if (!(overallAverage > 0)) {
    // A zero (or negative) baseline cannot produce a meaningful index.
    return undefined;
  }

  const months = [...byMonth.keys()].sort((a, b) => a - b);
  const monthlyIndex: MonthSeasonality[] = months.map((month) => {
    const bucket = byMonth.get(month) ?? [];
    const average = bucket.reduce((sum, value) => sum + value, 0) / bucket.length;
    return {
      month,
      average,
      index: average / overallAverage,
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
    amplitude: trough.index > 0 ? peak.index / trough.index : peak.index,
    sampleSize,
    monthsObserved: months.length,
    methodology: `monthly average relative to the overall average (${sampleSize} observations across ${months.length} months)`,
    confidence: clamp01(confidenceForSample(sampleSize, SUFFICIENT_SAMPLE)),
  };
}
