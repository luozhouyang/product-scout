import {
  clampScore,
  OPPORTUNITY_DIMENSIONS,
  OPPORTUNITY_WEIGHTS,
  roundTo,
  type OpportunityDimension,
  type OpportunityDimensionScores,
} from './model.ts';

/**
 * Result of applying the §12.2 missing-data policy.
 *
 * The partial score is renormalized by the weight that is actually available:
 * a missing dimension contributes neither a value nor its weight, so it can
 * never pull the score toward 0 or 100. `coverage` makes the omitted weight
 * explicit to the caller.
 */
export interface MissingDataResult {
  availableDimensions: OpportunityDimension[];
  missingDimensions: OpportunityDimension[];
  /** Sum of weights for the available dimensions (0–1). */
  availableWeight: number;
  /** Sum of all dimension weights; the renormalization denominator. */
  totalWeight: number;
  /** `availableWeight / totalWeight`; 0 when no dimension is available. */
  coverage: number;
  /** Clamped scores for the available dimensions only. */
  availableScores: OpportunityDimensionScores;
  /** Sum of `score × weight` over the available dimensions. */
  weightedScore: number;
  /** Partial score normalized by `availableWeight`; absent when nothing is available. */
  totalScore?: number | undefined;
}

/**
 * Splits dimension scores into available and missing, computes weight coverage
 * and the renormalized partial score.
 *
 * Non-finite dimension values are treated as missing. Finite values outside
 * 0–100 are clamped; they are still real observations, not fabricated ones.
 */
export function handleMissingDimensions(scores: OpportunityDimensionScores): MissingDataResult {
  const availableDimensions: OpportunityDimension[] = [];
  const missingDimensions: OpportunityDimension[] = [];
  const availableScores: OpportunityDimensionScores = {};
  let availableWeight = 0;
  let weightedScore = 0;

  for (const dimension of OPPORTUNITY_DIMENSIONS) {
    const raw = scores[dimension];
    const value = raw === undefined ? undefined : clampScore(raw);

    if (value === undefined) {
      missingDimensions.push(dimension);
      continue;
    }

    const weight = OPPORTUNITY_WEIGHTS[dimension];
    availableDimensions.push(dimension);
    availableScores[dimension] = value;
    availableWeight += weight;
    weightedScore += value * weight;
  }

  const totalWeight = OPPORTUNITY_DIMENSIONS.reduce(
    (sum, dimension) => sum + OPPORTUNITY_WEIGHTS[dimension],
    0,
  );
  const coverage = totalWeight > 0 ? roundTo(availableWeight / totalWeight, 6) : 0;

  return {
    availableDimensions,
    missingDimensions,
    availableWeight,
    totalWeight,
    coverage,
    availableScores,
    weightedScore,
    ...(availableWeight > 0 ? { totalScore: weightedScore / availableWeight } : {}),
  };
}
