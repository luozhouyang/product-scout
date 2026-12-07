import { index, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const opportunities = sqliteTable(
  'opportunities',
  {
    id: text('id').primaryKey(),
    nicheId: text('niche_id'),
    name: text('name').notNull(),
    description: text('description'),
    targetMarketsJson: text('target_markets_json').notNull().default('[]'),
    platformsJson: text('platforms_json').notNull().default('[]'),
    status: text('status').notNull(),
    score: real('score'),
    confidence: real('confidence'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_opportunities_niche').on(table.nicheId),
    index('idx_opportunities_status').on(table.status),
    index('idx_opportunities_score').on(table.score),
    index('idx_opportunities_created_at').on(table.createdAt),
  ],
);

export const opportunityScores = sqliteTable(
  'opportunity_scores',
  {
    id: text('id').primaryKey(),
    opportunityId: text('opportunity_id').notNull(),
    dimension: text('dimension').notNull(),
    score: real('score').notNull(),
    weight: real('weight').notNull().default(1),
    confidence: real('confidence'),
    explanation: text('explanation'),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    // Scores are append-only; this supports history and latest-per-dimension reads.
    index('idx_opportunity_scores_opportunity_dimension_time').on(
      table.opportunityId,
      table.dimension,
      table.createdAt,
    ),
    index('idx_opportunity_scores_dimension').on(table.dimension),
    index('idx_opportunity_scores_score').on(table.score),
  ],
);

export const opportunityEvidence = sqliteTable(
  'opportunity_evidence',
  {
    opportunityId: text('opportunity_id').notNull(),
    evidenceId: text('evidence_id').notNull(),
    dimension: text('dimension').notNull(),
    weight: real('weight').notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.opportunityId, table.evidenceId, table.dimension] }),
    index('idx_opportunity_evidence_evidence').on(table.evidenceId),
    index('idx_opportunity_evidence_dimension').on(table.dimension),
  ],
);
