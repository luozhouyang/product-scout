import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const sellers = sqliteTable(
  'sellers',
  {
    id: text('id').primaryKey(),
    platform: text('platform').notNull(),
    externalId: text('external_id').notNull(),
    name: text('name'),
    country: text('country'),
    shopUrl: text('shop_url'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('ux_sellers_platform_external').on(table.platform, table.externalId),
    index('idx_sellers_name').on(table.name),
  ],
);
