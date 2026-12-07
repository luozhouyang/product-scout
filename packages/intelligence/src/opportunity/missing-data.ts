import {
  normalizeScore,
  OPPORTUNITY_DIMENSIONS,
  OPPORTUNITY_WEIGHTS,
  OUTPUT_PRECISION,
  roundTo,
  type OpportunityDimension,
  type OpportunityDimensionScores,
} from './model.ts';

export interface MissingDimensionOptions {
  /** Score-level evidence shared by every supplied dimension. */
  evidenceIds?: readonly string[] | undefined;
  /** Per-dimension evidence, overriding `evidenceIds` for that dimension. */
  dimensionEvidence?: Partial<Record<OpportunityDimension, readonly string[]>> | undefined;
}

/**
 * Result of applying the §12.2 missing-data policy.
 *
 * The partial score is renormalized by the weight that is actually available:
 * a dimension contributes neither a value nor its weight unless it has both a
 * valid score and evidence, so it can never pull the score toward 0 or 100.
 * `coverage` makes the omitted weight explicit to the caller.
 */
export interface MissingDataResult {
  availableDimensions: OpportunityDimension[];
  missingDimensions: OpportunityDimension[];
  /** Dimensions with a numeric score but no supporting evidence. */
  unevidencedDimensions: OpportunityDimension[];
  /** Sum of weights for the available dimensions (0–1). */
  availableWeight: number;
  /** Sum of all dimension weights; the renormalization denominator. */
  totalWeight: number;
  /** Rounded `availableWeight / totalWeight` for output; 0 when nothing is available. */
  coverage: number;
  /** Clamped scores for the available dimensions only. */
  availableScores: OpportunityDimensionScores;
  /** Sum of `score × weight` over the available dimensions. */
  weightedScore: number;
  /** Rounded partial score; absent when nothing is available. */
  totalScore?: number | undefined;
}

/** Evidence is meaningful only when at least one non-blank id is present. */
function hasEvidence(ids: readonly string[] | undefined): boolean {
  return ids !== undefined && ids.some((id) => id.trim().length > 0);
}

/**
 * Splits dimension scores into available and missing, computes weight coverage
 * and the renormalized partial score.
 *
 * A dimension is available only when its value is a finite score in 0–100 and
 * it has non-empty evidence (per-dimension evidence first, then score-level
 * evidence). A supplied value without evidence is reported as missing and its
 * weight leaves the coverage — it is never imputed.
 */
export function handleMissingDimensions(
  scores: OpportunityDimensionScores,
  options: MissingDimensionOptions = {},
): MissingDataResult {
  const availableDimensions: OpportunityDimension[] = [];
  const missingDimensions: OpportunityDimension[] = [];
  const unevidencedDimensions: OpportunityDimension[] = [];
  const availableScores: OpportunityDimensionScores = {};
  let availableWeight = 0;
  let weightedScore = 0;

  for (const dimension of OPPORTUNITY_DIMENSIONS) {
    const raw = scores[dimension];
    const value = raw === undefined ? undefined : normalizeScore(raw);

    if (value === undefined) {
      missingDimensions.push(dimension);
      continue;
    }

    const evidence = options.dimensionEvidence?.[dimension] ?? options.evidenceIds;
    if (!hasEvidence(evidence)) {
      missingDimensions.push(dimension);
      unevidencedDimensions.push(dimension);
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
  const coverage = totalWeight > 0 ? roundTo(availableWeight / totalWeight, OUTPUT_PRECISION) : 0;

  return {
    availableDimensions,
    missingDimensions,
    unevidencedDimensions,
    availableWeight,
    totalWeight,
    coverage,
    availableScores,
    weightedScore,
    ...(availableWeight > 0
      ? { totalScore: roundTo(weightedScore / availableWeight, OUTPUT_PRECISION) }
      : {}),
  };
}
