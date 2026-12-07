/**
 * Metric primitives for the market validation engine (spec §11.3).
 *
 * A metric is only produced when its underlying observations exist. Callers can
 * always tell provenance apart because `sourceType`, `methodology`,
 * `confidence` and `evidenceIds` travel with the value. A metric is never
 * upgraded to certainty just because other metrics are complete.
 */

export interface MetricValue {
  value: number;

  unit: string;

  sourceType: string;

  methodology?: string;

  confidence: number;

  evidenceIds: string[];
}

export interface BuildMetricValueInput {
  value: number;

  unit: string;

  sourceType: string;

  methodology?: string;

  /** Unknown confidence defaults to 0.5, never to certainty. */
  confidence?: number;

  evidenceIds?: string[];
}

export const DEFAULT_METRIC_CONFIDENCE = 0.5;

/**
 * Direct observations cap below certainty: a sample can be indicative without
 * being exhaustive.
 */
export const MAX_OBSERVED_CONFIDENCE = 0.9;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function confidenceForSample(sampleSize: number, sufficientSample = 10): number {
  if (!Number.isFinite(sampleSize) || sampleSize <= 0) {
    return 0;
  }
  return Math.min(MAX_OBSERVED_CONFIDENCE, 0.3 + 0.6 * Math.min(1, sampleSize / sufficientSample));
}

export function dedupeIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of ids) {
    if (id.length === 0 || seen.has(id)) {
      continue;
    }
    seen.add(id);
    result.push(id);
  }
  return result;
}

export function buildMetricValue(input: BuildMetricValueInput): MetricValue {
  if (!Number.isFinite(input.value)) {
    throw new TypeError('metric value must be a finite number');
  }

  const methodology = input.methodology?.trim();
  const confidence =
    input.confidence === undefined ? DEFAULT_METRIC_CONFIDENCE : clamp01(input.confidence);

  return {
    value: input.value,
    unit: input.unit,
    sourceType: input.sourceType,
    ...(methodology === undefined || methodology.length === 0 ? {} : { methodology }),
    confidence,
    evidenceIds: dedupeIds(input.evidenceIds ?? []),
  };
}

export function median(values: readonly number[]): number | undefined {
  return quantile(values, 0.5);
}

/**
 * R-7 (linear interpolation) quantile, matching common spreadsheet behaviour.
 */
export function quantile(values: readonly number[], p: number): number | undefined {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return undefined;
  }

  const position = (sorted.length - 1) * clamp01(p);
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = sorted[lowerIndex];
  const upper = sorted[upperIndex];

  if (lower === undefined || upper === undefined) {
    return undefined;
  }

  const fraction = position - lowerIndex;
  return lower + (upper - lower) * fraction;
}
