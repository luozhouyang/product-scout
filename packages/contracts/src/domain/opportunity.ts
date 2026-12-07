import { z } from 'zod';

import { ConfidenceSchema, IdSchema, IsoDateSchema, ScoreSchema } from '../schemas/primitives.ts';

export const OpportunitySchema = z.object({
  id: IdSchema,
  nicheId: IdSchema.optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  targetMarkets: z.array(z.string().min(1)),
  platforms: z.array(z.string().min(1)),
  status: z.string().min(1),
  score: ScoreSchema.optional(),
  confidence: ConfidenceSchema.optional(),
  createdAt: IsoDateSchema,
});

export type Opportunity = z.infer<typeof OpportunitySchema>;

export const OpportunityDimensionsSchema = z.object({
  demand: ScoreSchema,
  growth: ScoreSchema,
  competition: ScoreSchema,
  profitability: ScoreSchema,
  entryFeasibility: ScoreSchema,
});

export type OpportunityDimensions = z.infer<typeof OpportunityDimensionsSchema>;

export const OpportunityScoreStatusSchema = z.enum([
  'scored',
  'low_confidence',
  'insufficient_data',
]);

export type OpportunityScoreStatus = z.infer<typeof OpportunityScoreStatusSchema>;

export const OpportunityScoreSchema = z.object({
  opportunityId: IdSchema,
  /** Absent when no dimension could be scored; never imputed as 0. */
  totalScore: ScoreSchema.optional(),
  /** Partial by design: only measured, evidence-backed dimensions are present. */
  dimensions: OpportunityDimensionsSchema.partial(),
  evidenceConfidence: ConfidenceSchema,
  missingData: z.array(z.string()),
  scoreVersion: z.string().min(1),
  /** Share of scoring inputs that were actually available, 0–1. */
  coverage: ConfidenceSchema,
  status: OpportunityScoreStatusSchema,
});

export type OpportunityScore = z.infer<typeof OpportunityScoreSchema>;

export const OpportunityDimensionSchema = z.enum([
  'demand',
  'growth',
  'competition',
  'profitability',
  'entryFeasibility',
]);

export type OpportunityDimension = z.infer<typeof OpportunityDimensionSchema>;

export const OpportunityEvidenceSchema = z.object({
  opportunityId: IdSchema,
  evidenceId: IdSchema,
  dimension: OpportunityDimensionSchema,
  weight: ConfidenceSchema,
});

export type OpportunityEvidence = z.infer<typeof OpportunityEvidenceSchema>;
