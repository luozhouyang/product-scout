import { index, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const productCategories = sqliteTable('product_categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  parentId: text('parent_id'),
  createdAt: text('created_at').notNull(),
});

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    canonicalName: text('canonical_name').notNull(),
    description: text('description'),
    categoryId: text('category_id'),
    productType: text('product_type').notNull().default('unknown'),
    attributesJson: text('attributes_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_products_category').on(table.categoryId)],
);

export const platformListings = sqliteTable(
  'platform_listings',
  {
    id: text('id').primaryKey(),
    productId: text('product_id'),
    platformId: text('platform_id').notNull(),
    externalId: text('external_id').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    price: real('price'),
    currency: text('currency'),
    sellerId: text('seller_id'),
    category: text('category'),
    imageUrlsJson: text('image_urls_json').notNull().default('[]'),
    attributesJson: text('attributes_json').notNull().default('{}'),
    firstSeenAt: text('first_seen_at').notNull(),
    lastSeenAt: text('last_seen_at').notNull(),
  },
  (table) => [
    uniqueIndex('ux_platform_listings_platform_external').on(table.platformId, table.externalId),
    index('idx_platform_listings_platform').on(table.platformId),
    index('idx_platform_listings_product').on(table.productId),
    index('idx_platform_listings_seller').on(table.sellerId),
    index('idx_platform_listings_last_seen').on(table.lastSeenAt),
  ],
);

export const productMatches = sqliteTable(
  'product_matches',
  {
    id: text('id').primaryKey(),
    sourceListingId: text('source_listing_id').notNull(),
    targetListingId: text('target_listing_id').notNull(),
    matchType: text('match_type').notNull(),
    confidence: real('confidence').notNull(),
    matchingMethod: text('matching_method').notNull(),
    reviewedAt: text('reviewed_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('ux_product_matches_pair').on(
      table.sourceListingId,
      table.targetListingId,
      table.matchType,
    ),
    index('idx_product_matches_source').on(table.sourceListingId),
    index('idx_product_matches_target').on(table.targetListingId),
  ],
);
