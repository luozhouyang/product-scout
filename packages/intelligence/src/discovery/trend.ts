/**
 * Keyword trend classification using a least-squares slope.
 *
 * A trend is only classified with at least two valid points. The relative
 * slope (`slope / mean`) is compared against a +/-5% threshold so that the
 * result does not depend on the absolute scale of the series.
 */

export type TrendDirection = 'rising' | 'stable' | 'declining' | 'unknown';

export interface TrendPoint {
  /** ISO-8601 timestamp for the observation. */
  observedAt: string;
  /** Observed value at that timestamp (search volume, interest, ...). */
  value: number;
}

const RELATIVE_SLOPE_THRESHOLD = 0.05;
const MILLISECONDS_PER_MONTH = 30.4375 * 24 * 60 * 60 * 1000;

/**
 * Classifies the direction of a trend series.
 *
 * Returns `unknown` with fewer than two valid points or when every point
 * shares the same timestamp, because no slope can be estimated.
 */
export function classifyTrend(observations: readonly TrendPoint[]): TrendDirection {
  const points = observations
    .filter(
      (point) => Number.isFinite(point.value) && Number.isFinite(Date.parse(point.observedAt)),
    )
    .map((point) => ({ timestamp: Date.parse(point.observedAt), value: point.value }))
    .sort((a, b) => a.timestamp - b.timestamp);

  if (points.length < 2) {
    return 'unknown';
  }

  const first = points[0];
  if (first === undefined) {
    return 'unknown';
  }

  const positions = points.map(
    (point) => (point.timestamp - first.timestamp) / MILLISECONDS_PER_MONTH,
  );
  const meanPosition = positions.reduce((sum, position) => sum + position, 0) / positions.length;
  const meanValue = points.reduce((sum, point) => sum + point.value, 0) / points.length;

  let covariance = 0;
  let variance = 0;
  for (let index = 0; index < points.length; index += 1) {
    const positionDelta = (positions[index] ?? 0) - meanPosition;
    const valueDelta = (points[index]?.value ?? 0) - meanValue;
    covariance += positionDelta * valueDelta;
    variance += positionDelta * positionDelta;
  }

  if (variance === 0) {
    return 'unknown';
  }

  const slope = covariance / variance;

  if (meanValue === 0) {
    // The relative slope is undefined at a zero mean. A flat zero series is
    // genuinely stable, but any movement cannot be expressed as a ratio.
    return slope === 0 ? 'stable' : 'unknown';
  }

  const relativeSlope = slope / meanValue;

  if (relativeSlope > RELATIVE_SLOPE_THRESHOLD) {
    return 'rising';
  }
  if (relativeSlope < -RELATIVE_SLOPE_THRESHOLD) {
    return 'declining';
  }
  return 'stable';
}
