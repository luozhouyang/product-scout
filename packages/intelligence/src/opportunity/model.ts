/**
 * Opportunity scoring model (architecture §12).
 *
 * A score is a weighted average of five normalized dimensions. The weights are
 * versioned with the score so a later weight configuration can be compared
 * against earlier results. Credibility is deliberately *not* part of the score:
 * `evidenceConfidence` travels beside `totalScore` so a high score backed by
 * weak evidence is never presented as a certainty.
 *
 * Missing data is represented as an absent property, never as `0` (pessimistic)
 * or `100` (optimistic). See `missing-data.ts` for the renormalization rule.
 */

/** Dimension order is also the order used in `missingData` and coverage math. */
export const OPPORTUNITY_DIMENSIONS = [
  'demand',
  'growth',
  'competition',
  'profitability',
  'entryFeasibility',
] as const;

export type OpportunityDimension = (typeof OPPORTUNITY_DIMENSIONS)[number];

/** §12.1 weights: 25 / 15 / 20 / 25 / 15 (sum 1). */
export const OPPORTUNITY_WEIGHTS = {
  demand: 0.25,
  growth: 0.15,
  competition: 0.2,
  profitability: 0.25,
  entryFeasibility: 0.15,
} as const satisfies Record<OpportunityDimension, number>;

export const OPPORTUNITY_SCORE_VERSION = 'opportunity-v1';

/** Below this share of available weight the score is not usable. */
export const MIN_SCORABLE_COVERAGE = 0.6;

/** Below this evidence confidence the score is only indicative. */
export const MIN_CONFIDENT_EVIDENCE = 0.5;

export interface OpportunityDimensionScores {
  demand?: number | undefined;
  growth?: number | undefined;
  competition?: number | undefined;
  profitability?: number | undefined;
  entryFeasibility?: number | undefined;
}

export interface OpportunityScoreInput {
  opportunityId: string;
  /** Dimensions in the 0–100 range. Omit a dimension when it is unknown. */
  dimensions: OpportunityDimensionScores;
  /** Evidence credibility in the 0–1 range; separated from the score itself. */
  evidenceConfidence: number;
  /** Evidence backing the supplied dimensions. Informational: scoring never invents evidence. */
  evidenceIds?: readonly string[] | undefined;
}

export type OpportunityScoreStatus = 'scored' | 'low_confidence' | 'insufficient_data';

export interface OpportunityScore {
  opportunityId: string;
  /** Absent only when no dimension is available; never imputed. */
  totalScore?: number | undefined;
  /** Only the dimensions that were actually available and valid. */
  dimensions: OpportunityDimensionScores;
  evidenceConfidence: number;
  /** Available weight divided by total weight (0–1). */
  coverage: number;
  missingData: OpportunityDimension[];
  status: OpportunityScoreStatus;
  scoreVersion: string;
}

/**
 * Clamps a finite dimension score to 0–100. Non-finite input is treated as
 * missing (`undefined`) rather than being coerced to a number.
 */
export function clampScore(value: number): number | undefined {
  if (!Number.isFinite(value)) {
    return undefined;
  }
  return Math.min(100, Math.max(0, value));
}

/** Clamps a credibility value to 0–1; non-finite input falls back to 0. */
export function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/** Rounds to a fixed number of decimal places without locale-sensitive formatting. */
export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}
