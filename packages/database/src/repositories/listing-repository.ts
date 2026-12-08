import { and, asc, desc, eq, ne } from 'drizzle-orm';

import type { JsonObject } from '@product-intelligence/contracts';

import type { DatabaseClient } from '../client.ts';
import { platformListings } from '../schema/index.ts';
import { escapeFtsQuery } from '../schema/fts.ts';
import { parseJson, stringifyJson } from './json.ts';

export interface UpsertListingInput {
  id: string;
  productId?: string | undefined;
  platformId: string;
  externalId: string;
  url: string;
  title: string;
  description?: string | undefined;
  price?: number | undefined;
  currency?: string | undefined;
  sellerId?: string | undefined;
  category?: string | undefined;
  imageUrls?: string[] | undefined;
  attributes?: JsonObject | undefined;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface ListingRecord {
  id: string;
  productId?: string | undefined;
  platformId: string;
  externalId: string;
  url: string;
  title: string;
  description?: string | undefined;
  price?: number | undefined;
  currency?: string | undefined;
  sellerId?: string | undefined;
  category?: string | undefined;
  imageUrls: string[];
  attributes: JsonObject;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface MatchCandidateQuery {
  /** Current listing id, excluded from the result. */
  listingId: string;
  category?: string | undefined;
  limit?: number | undefined;
}

interface RawListingRow {
  id: string;
  product_id: string | null;
  platform_id: string;
  external_id: string;
  url: string;
  title: string;
  description: string | null;
  price: number | null;
  currency: string | null;
  seller_id: string | null;
  category: string | null;
  image_urls_json: string;
  attributes_json: string;
  first_seen_at: string;
  last_seen_at: string;
}

type ListingRow = typeof platformListings.$inferSelect;

export class ListingRepository {
  constructor(private readonly db: DatabaseClient) {}

  upsert(input: UpsertListingInput): ListingRecord {
    const values = toValues(input);
    const row = this.db
      .insert(platformListings)
      .values(values)
      .onConflictDoUpdate({
        target: [platformListings.platformId, platformListings.externalId],
        // Keep the original surrogate id: observations and evidence point at it.
        set: {
          productId: values.productId,
          url: values.url,
          title: values.title,
          description: values.description,
          price: values.price,
          currency: values.currency,
          sellerId: values.sellerId,
          category: values.category,
          imageUrlsJson: values.imageUrlsJson,
          attributesJson: values.attributesJson,
          lastSeenAt: values.lastSeenAt,
        },
      })
      .returning()
      .get();

    return toRecord(row);
  }

  findById(id: string): ListingRecord | undefined {
    const row = this.db.select().from(platformListings).where(eq(platformListings.id, id)).get();
    return row ? toRecord(row) : undefined;
  }

  findByPlatformExternalId(platformId: string, externalId: string): ListingRecord | undefined {
    const row = this.db
      .select()
      .from(platformListings)
      .where(
        and(
          eq(platformListings.platformId, platformId),
          eq(platformListings.externalId, externalId),
        ),
      )
      .get();
    return row ? toRecord(row) : undefined;
  }

  /**
   * Every persisted listing, newest first, id ascending as the tie-break.
   *
   * This is a bounded local corpus, not a platform-wide snapshot: callers must
   * describe aggregates derived from it as local persisted data.
   */
  list(): ListingRecord[] {
    return this.db
      .select()
      .from(platformListings)
      .orderBy(desc(platformListings.lastSeenAt), asc(platformListings.id))
      .all()
      .map(toRecord);
  }

  /**
   * Repository candidates for cross-run product matching: most recently seen
   * listings in the same category (or any category when omitted).
   */
  findMatchCandidates(query: MatchCandidateQuery): ListingRecord[] {
    const limit = Math.max(1, query.limit ?? 50);
    const conditions =
      query.category === undefined || query.category.trim().length === 0
        ? [ne(platformListings.id, query.listingId)]
        : [ne(platformListings.id, query.listingId), eq(platformListings.category, query.category)];

    return this.db
      .select()
      .from(platformListings)
      .where(and(...conditions))
      .orderBy(desc(platformListings.lastSeenAt))
      .limit(limit)
      .all()
      .map(toRecord);
  }

  /** Full-text search over title and description. */
  search(query: string, limit = 20): ListingRecord[] {
    const escaped = escapeFtsQuery(query);
    if (escaped.length === 0) {
      return [];
    }

    const rows = this.db.$client
      .prepare(
        `SELECT l.*
           FROM listing_fts
           JOIN platform_listings AS l ON l.rowid = listing_fts.rowid
          WHERE listing_fts MATCH ?
          ORDER BY bm25(listing_fts)
          LIMIT ?`,
      )
      .all(escaped, limit) as RawListingRow[];

    return rows.map(toRawRecord);
  }
}

function toValues(input: UpsertListingInput) {
  return {
    id: input.id,
    productId: input.productId ?? null,
    platformId: input.platformId,
    externalId: input.externalId,
    url: input.url,
    title: input.title,
    description: input.description ?? null,
    price: input.price ?? null,
    currency: input.currency ?? null,
    sellerId: input.sellerId ?? null,
    category: input.category ?? null,
    imageUrlsJson: JSON.stringify(input.imageUrls ?? []),
    attributesJson: stringifyJson(input.attributes ?? {}),
    firstSeenAt: input.firstSeenAt,
    lastSeenAt: input.lastSeenAt,
  };
}

function toRecord(row: ListingRow): ListingRecord {
  return {
    id: row.id,
    productId: row.productId ?? undefined,
    platformId: row.platformId,
    externalId: row.externalId,
    url: row.url,
    title: row.title,
    description: row.description ?? undefined,
    price: row.price ?? undefined,
    currency: row.currency ?? undefined,
    sellerId: row.sellerId ?? undefined,
    category: row.category ?? undefined,
    imageUrls: parseJson<string[]>(row.imageUrlsJson, []),
    attributes: parseJson<JsonObject>(row.attributesJson, {}),
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
  };
}

function toRawRecord(row: RawListingRow): ListingRecord {
  return {
    id: row.id,
    productId: row.product_id ?? undefined,
    platformId: row.platform_id,
    externalId: row.external_id,
    url: row.url,
    title: row.title,
    description: row.description ?? undefined,
    price: row.price ?? undefined,
    currency: row.currency ?? undefined,
    sellerId: row.seller_id ?? undefined,
    category: row.category ?? undefined,
    imageUrls: parseJson<string[]>(row.image_urls_json, []),
    attributes: parseJson<JsonObject>(row.attributes_json, {}),
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
  };
}
