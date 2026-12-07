import { index, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const reviews = sqliteTable(
  'reviews',
  {
    id: text('id').primaryKey(),
    listingId: text('listing_id').notNull(),
    externalId: text('external_id').notNull(),
    rating: real('rating').notNull(),
    content: text('content').notNull(),
    language: text('language'),
    country: text('country'),
    createdAt: text('created_at').notNull(),
    collectedAt: text('collected_at').notNull(),
    evidenceId: text('evidence_id'),
  },
  (table) => [
    uniqueIndex('ux_reviews_listing_external').on(table.listingId, table.externalId),
    index('idx_reviews_listing').on(table.listingId),
    index('idx_reviews_created_at').on(table.createdAt),
  ],
);
