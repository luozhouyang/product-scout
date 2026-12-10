import { z } from 'zod';

import { IdSchema, IsoDateSchema, JsonObjectSchema } from '../schemas/primitives.ts';

export const ResearchRunStatusSchema = z.enum(['open', 'finalized', 'abandoned']);
export type ResearchRunStatus = z.infer<typeof ResearchRunStatusSchema>;

export const ResearchNoteKindSchema = z.enum([
  'objective',
  'hypothesis',
  'finding',
  'constraint',
  'decision',
]);
export type ResearchNoteKind = z.infer<typeof ResearchNoteKindSchema>;

export const ResearchArtifactKindSchema = z.enum([
  'market',
  'competition',
  'customer',
  'profit',
  'trend',
  'discovery',
  'entry',
]);
export type ResearchArtifactKind = z.infer<typeof ResearchArtifactKindSchema>;

export const ResearchArtifactStatusSchema = z.enum(['fresh', 'stale', 'rejected']);
export type ResearchArtifactStatus = z.infer<typeof ResearchArtifactStatusSchema>;

export const ResearchRunSchema = z.object({
  id: IdSchema,
  sessionId: IdSchema.optional(),
  objective: z.string().min(1),
  markets: z.array(z.string().min(1)),
  platforms: z.array(z.string().min(1)),
  constraints: JsonObjectSchema,
  status: ResearchRunStatusSchema,
  createdAt: IsoDateSchema,
  updatedAt: IsoDateSchema.optional(),
});
export type ResearchRun = z.infer<typeof ResearchRunSchema>;

export const ResearchRunNoteSchema = z.object({
  id: IdSchema,
  researchId: IdSchema,
  kind: ResearchNoteKindSchema,
  content: z.string().min(1),
  evidenceIds: z.array(z.string().min(1)),
  createdAt: IsoDateSchema,
});
export type ResearchRunNote = z.infer<typeof ResearchRunNoteSchema>;

export const ResearchArtifactSchema = z.object({
  id: IdSchema,
  researchId: IdSchema,
  kind: ResearchArtifactKindSchema,
  scope: JsonObjectSchema,
  output: z.unknown(),
  evidenceIds: z.array(z.string().min(1)),
  unknowns: z.array(z.string().min(1)),
  inputHash: z.string().min(1),
  status: ResearchArtifactStatusSchema,
  computedAt: IsoDateSchema,
});
export type ResearchArtifact = z.infer<typeof ResearchArtifactSchema>;

export const ResearchCoverageSchema = z.object({
  listings: z.number().int().nonnegative(),
  priced: z.number().min(0).max(1),
  sellers: z.number().int().nonnegative(),
  /** Maximum number of observation timestamps for a single listing (trend depth). */
  observationPoints: z.number().int().nonnegative(),
  reviews: z.number().int().nonnegative(),
});
export type ResearchCoverage = z.infer<typeof ResearchCoverageSchema>;

export const ResearchGapSchema = z.object({
  code: z.string().min(1),
  blocks: z.array(z.string().min(1)),
  message: z.string().min(1),
  next: z.object({ tool: z.string().min(1), args: JsonObjectSchema }).optional(),
});
export type ResearchGap = z.infer<typeof ResearchGapSchema>;

export const ResearchBudgetSchema = z.object({
  toolCalls: z.number().int().nonnegative(),
  collections: z.number().int().nonnegative(),
  elapsedMs: z.number().int().nonnegative(),
});
export type ResearchBudget = z.infer<typeof ResearchBudgetSchema>;

export const ResearchContextSchema = z.object({
  research: ResearchRunSchema,
  coverage: ResearchCoverageSchema,
  unknowns: z.array(z.string().min(1)),
  gaps: z.array(ResearchGapSchema),
  artifacts: z.array(ResearchArtifactSchema),
  notes: z.array(ResearchRunNoteSchema),
  budget: ResearchBudgetSchema,
});
export type ResearchContext = z.infer<typeof ResearchContextSchema>;

export const ResearchCriticFindingSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string().min(1),
  artifactId: IdSchema.optional(),
});
export type ResearchCriticFinding = z.infer<typeof ResearchCriticFindingSchema>;

export const ResearchCriticReportSchema = z.object({
  findings: z.array(ResearchCriticFindingSchema),
  checkedAt: IsoDateSchema,
});
export type ResearchCriticReport = z.infer<typeof ResearchCriticReportSchema>;

export const ResearchPublishResultSchema = z.object({
  status: z.enum(['published', 'inconclusive']),
  reportId: IdSchema,
  filePath: z.string().min(1),
  confidence: z.number().min(0).max(1),
  unknowns: z.array(z.string().min(1)),
  nextDataToCollect: z.array(z.string().min(1)),
  findings: z.array(ResearchCriticFindingSchema),
});
export type ResearchPublishResult = z.infer<typeof ResearchPublishResultSchema>;
