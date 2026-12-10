import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const researchRuns = sqliteTable(
  'research_runs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').unique(),
    objective: text('objective').notNull(),
    marketsJson: text('markets_json').notNull().default('[]'),
    platformsJson: text('platforms_json').notNull().default('[]'),
    constraintsJson: text('constraints_json').notNull().default('{}'),
    status: text('status').notNull().default('open'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at'),
  },
  (table) => [index('idx_research_runs_status').on(table.status)],
);

export const researchRunNotes = sqliteTable(
  'research_run_notes',
  {
    id: text('id').primaryKey(),
    researchId: text('research_id').notNull(),
    kind: text('kind').notNull(),
    content: text('content').notNull(),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_research_run_notes_run').on(table.researchId, table.createdAt)],
);

export const researchArtifacts = sqliteTable(
  'research_artifacts',
  {
    id: text('id').primaryKey(),
    researchId: text('research_id').notNull(),
    kind: text('kind').notNull(),
    scopeJson: text('scope_json').notNull().default('{}'),
    outputJson: text('output_json').notNull().default('{}'),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    unknownsJson: text('unknowns_json').notNull().default('[]'),
    inputHash: text('input_hash').notNull(),
    status: text('status').notNull().default('fresh'),
    computedAt: text('computed_at').notNull(),
  },
  (table) => [
    index('idx_research_artifacts_run').on(table.researchId, table.kind),
    uniqueIndex('idx_research_artifacts_run_hash').on(
      table.researchId,
      table.kind,
      table.inputHash,
    ),
  ],
);

export const researchEvents = sqliteTable(
  'research_events',
  {
    id: text('id').primaryKey(),
    researchId: text('research_id').notNull(),
    tool: text('tool').notNull(),
    inputHash: text('input_hash').notNull(),
    outcome: text('outcome').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_research_events_run').on(table.researchId, table.createdAt)],
);
