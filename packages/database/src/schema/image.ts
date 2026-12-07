import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const storedImages = sqliteTable(
  'stored_images',
  {
    id: text('id').primaryKey(),
    sourceUrl: text('source_url').notNull(),
    localPath: text('local_path'),
    contentHash: text('content_hash'),
    width: integer('width'),
    height: integer('height'),
    mimeType: text('mime_type'),
    downloadedAt: text('downloaded_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('ux_stored_images_source_url').on(table.sourceUrl),
    index('idx_stored_images_content_hash').on(table.contentHash),
  ],
);
