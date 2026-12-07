import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const markets = sqliteTable(
  'markets',
  {
    id: text('id').primaryKey(),
    countryCode: text('country_code').notNull(),
    name: text('name').notNull(),
    currency: text('currency').notNull(),
    language: text('language'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [uniqueIndex('ux_markets_country').on(table.countryCode)],
);

export const niches = sqliteTable(
  'niches',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    marketId: text('market_id'),
    description: text('description'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_niches_market').on(table.marketId)],
);

export const keywords = sqliteTable(
  'keywords',
  {
    id: text('id').primaryKey(),
    term: text('term').notNull(),
    normalizedTerm: text('normalized_term').notNull(),
    marketId: text('market_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('ux_keywords_normalized_market').on(table.normalizedTerm, table.marketId),
    index('idx_keywords_market').on(table.marketId),
  ],
);

export const nicheKeywords = sqliteTable(
  'niche_keywords',
  {
    nicheId: text('niche_id').notNull(),
    keywordId: text('keyword_id').notNull(),
    weight: real('weight').notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.nicheId, table.keywordId] }),
    index('idx_niche_keywords_keyword').on(table.keywordId),
  ],
);

export const keywordObservations = sqliteTable(
  'keyword_observations',
  {
    id: text('id').primaryKey(),
    keywordId: text('keyword_id').notNull(),
    observedAt: text('observed_at').notNull(),
    searchVolume: integer('search_volume'),
    trendIndex: real('trend_index'),
    sourceId: text('source_id').notNull(),
    evidenceId: text('evidence_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_keyword_observations_keyword_time').on(table.keywordId, table.observedAt),
    index('idx_keyword_observations_source').on(table.sourceId),
  ],
);

export const trendObservations = sqliteTable(
  'trend_observations',
  {
    id: text('id').primaryKey(),
    keywordId: text('keyword_id').notNull(),
    periodStart: text('period_start').notNull(),
    periodEnd: text('period_end').notNull(),
    value: real('value').notNull(),
    sourceId: text('source_id').notNull(),
    evidenceId: text('evidence_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_trend_observations_keyword_period').on(table.keywordId, table.periodStart),
    index('idx_trend_observations_source').on(table.sourceId),
  ],
);
