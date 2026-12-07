import { index, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const evidence = sqliteTable(
  'evidence',
  {
    id: text('id').primaryKey(),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id'),
    sourceUrl: text('source_url'),
    observedAt: text('observed_at'),
    collectedAt: text('collected_at').notNull(),
    fieldPath: text('field_path'),
    rawValue: text('raw_value'),
    normalizedValue: text('normalized_value'),
    methodology: text('methodology'),
    confidence: real('confidence'),
    metadataJson: text('metadata_json').notNull().default('{}'),
  },
  (table) => [
    index('idx_evidence_source').on(table.sourceType, table.sourceId),
    index('idx_evidence_source_type').on(table.sourceType),
    index('idx_evidence_observed_at').on(table.observedAt),
    index('idx_evidence_collected_at').on(table.collectedAt),
  ],
);
