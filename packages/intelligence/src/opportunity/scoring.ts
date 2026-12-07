import { handleMissingDimensions } from './missing-data.ts';
import {
  clampConfidence,
  MIN_CONFIDENT_EVIDENCE,
  MIN_SCORABLE_COVERAGE,
  OPPORTUNITY_SCORE_VERSION,
  type OpportunityScore,
  type OpportunityScoreInput,
  type OpportunityScoreStatus,
} from './model.ts';

/**
 * Scores one opportunity from whatever dimensions are actually available and
 * evidence-backed.
 *
 * - Only available dimensions participate, renormalized by their weights.
 * - `coverage` is the available share of total weight; below 0.6 the result is
 *   `insufficient_data`. The threshold compares unrounded weights, so float
 *   display rounding can never move a result across the boundary.
 * - `evidenceConfidence < 0.5` yields `low_confidence`; the score is still
 *   returned but must not be presented as a final conclusion.
 * - When nothing is available `totalScore` is absent, never 0.
 */
export function scoreOpportunity(input: OpportunityScoreInput): OpportunityScore {
  const opportunityId = input.opportunityId.trim();
  if (opportunityId.length === 0) {
    throw new TypeError('opportunityId must be a non-empty string');
  }

  const missing = handleMissingDimensions(input.dimensions, {
    evidenceIds: input.evidenceIds,
    dimensionEvidence: input.dimensionEvidence,
  });
  const evidenceConfidence = clampConfidence(input.evidenceConfidence);
  const meetsMinimumCoverage =
    missing.totalWeight > 0 &&
    missing.availableWeight >= MIN_SCORABLE_COVERAGE * missing.totalWeight;

  let status: OpportunityScoreStatus;
  if (!meetsMinimumCoverage) {
    status = 'insufficient_data';
  } else if (evidenceConfidence < MIN_CONFIDENT_EVIDENCE) {
    status = 'low_confidence';
  } else {
    status = 'scored';
  }

  return {
    opportunityId,
    ...(missing.totalScore === undefined ? {} : { totalScore: missing.totalScore }),
    dimensions: missing.availableScores,
    evidenceConfidence,
    coverage: missing.coverage,
    missingData: missing.missingDimensions,
    status,
    scoreVersion: OPPORTUNITY_SCORE_VERSION,
  };
}
