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
 * Scores one opportunity from whatever dimensions are actually available.
 *
 * - Only available dimensions participate, renormalized by their weights.
 * - `coverage` is the available share of total weight; below 0.6 the result is
 *   `insufficient_data`.
 * - `evidenceConfidence < 0.5` yields `low_confidence`; the score is still
 *   returned but must not be presented as a final conclusion.
 * - When nothing is available `totalScore` is absent, never 0.
 */
export function scoreOpportunity(input: OpportunityScoreInput): OpportunityScore {
  const missing = handleMissingDimensions(input.dimensions);
  const evidenceConfidence = clampConfidence(input.evidenceConfidence);

  let status: OpportunityScoreStatus;
  if (missing.coverage < MIN_SCORABLE_COVERAGE) {
    status = 'insufficient_data';
  } else if (evidenceConfidence < MIN_CONFIDENT_EVIDENCE) {
    status = 'low_confidence';
  } else {
    status = 'scored';
  }

  return {
    opportunityId: input.opportunityId,
    ...(missing.totalScore === undefined ? {} : { totalScore: missing.totalScore }),
    dimensions: missing.availableScores,
    evidenceConfidence,
    coverage: missing.coverage,
    missingData: missing.missingDimensions,
    status,
    scoreVersion: OPPORTUNITY_SCORE_VERSION,
  };
}
