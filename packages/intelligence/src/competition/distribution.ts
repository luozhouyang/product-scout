/**
 * Price distribution for a set of listings (architecture §11.4).
 *
 * Percentiles use linear interpolation between ordered observations, the same
 * convention as `PERCENTILE.INC` in spreadsheets. The distribution is purely
 * descriptive: it never invents a value when there are no observations.
 * Non-finite inputs (NaN, ±Infinity) and negative prices are treated as data
 * errors and dropped rather than propagated; zero is a valid price and kept.
 */
export interface PriceDistribution {
  /** Observed values after filtering and ascending sort. */
  values: number[];
  count: number;
  /** Inclusive minimum, absent when there are no observations. */
  min: number | undefined;
  /** Inclusive maximum, absent when there are no observations. */
  max: number | undefined;
  /** 25th percentile (linear interpolation). */
  p25: number | undefined;
  /** 50th percentile (linear interpolation). */
  median: number | undefined;
  /** 75th percentile (linear interpolation). */
  p75: number | undefined;
  /**
   * Currency the values are expressed in. `undefined` when the distribution is
   * computed for an unlabeled numeric input; the competition engine sets it
   * from the dominant listing currency.
   */
  currency: string | undefined;
}

const EMPTY_STATISTIC = undefined;

function valueAt(values: readonly number[], index: number): number {
  const value = values[index];
  if (value === undefined) {
    // Every caller derives the index from the array length, so this only fires
    // on an internal invariant violation. Throwing beats returning NaN.
    throw new RangeError('price distribution index out of range');
  }
  return value;
}

/**
 * Percentile with linear interpolation (`(n - 1) * p`), clamped to the
 * observed range for p in [0, 1].
 */
export function percentile(sortedValues: readonly number[], p: number): number | undefined {
  if (sortedValues.length === 0) {
    return EMPTY_STATISTIC;
  }
  if (sortedValues.length === 1) {
    return valueAt(sortedValues, 0);
  }

  const position = (sortedValues.length - 1) * Math.min(1, Math.max(0, p));
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = valueAt(sortedValues, lowerIndex);
  const upper = valueAt(sortedValues, upperIndex);

  if (lowerIndex === upperIndex) {
    return lower;
  }

  return lower + (upper - lower) * (position - lowerIndex);
}

/** Descriptive price statistics. Empty input yields an all-undefined shape. */
export function priceDistribution(values: readonly number[]): PriceDistribution {
  const finite = values.filter((value) => Number.isFinite(value) && value >= 0);
  const sorted = [...finite].sort((a, b) => a - b);

  return {
    values: sorted,
    count: sorted.length,
    min: sorted.length === 0 ? undefined : valueAt(sorted, 0),
    max: sorted.length === 0 ? undefined : valueAt(sorted, sorted.length - 1),
    p25: percentile(sorted, 0.25),
    median: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    currency: undefined,
  };
}
