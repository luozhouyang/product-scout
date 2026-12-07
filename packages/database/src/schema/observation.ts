import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const listingObservations = sqliteTable(
  'listing_observations',
  {
    id: text('id').primaryKey(),
    listingId: text('listing_id').notNull(),
    observedAt: text('observed_at').notNull(),
    price: real('price'),
    currency: text('currency'),
    reviewCount: integer('review_count'),
    rating: real('rating'),
    salesEstimate: real('sales_estimate'),
    revenueEstimate: real('revenue_estimate'),
    rank: integer('rank'),
    stockStatus: text('stock_status'),
    sourceId: text('source_id').notNull(),
    evidenceId: text('evidence_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_listing_observations_listing_time').on(table.listingId, table.observedAt),
    index('idx_listing_observations_source').on(table.sourceId),
    index('idx_listing_observations_observed_at').on(table.observedAt),
  ],
);

export const sellerObservations = sqliteTable(
  'seller_observations',
  {
    id: text('id').primaryKey(),
    sellerId: text('seller_id').notNull(),
    observedAt: text('observed_at').notNull(),
    listingCount: integer('listing_count').notNull(),
    totalReviewCount: integer('total_review_count').notNull(),
    averageRating: real('average_rating').notNull(),
    sourceId: text('source_id').notNull(),
    evidenceId: text('evidence_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_seller_observations_seller_time').on(table.sellerId, table.observedAt),
    index('idx_seller_observations_source').on(table.sourceId),
  ],
);
