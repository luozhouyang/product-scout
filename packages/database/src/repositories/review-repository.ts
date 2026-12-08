import { asc, count, desc, eq, type SQL } from 'drizzle-orm';

import type { DatabaseClient } from '../client.ts';
import { reviews } from '../schema/index.ts';

/** Narrow, read-only view of a persisted review. */
export interface ReviewRecord {
  id: string;
  listingId: string;
  rating: number;
  content: string;
  language?: string | undefined;
  country?: string | undefined;
  createdAt: string;
  collectedAt: string;
  evidenceId?: string | undefined;
}

type ReviewRow = typeof reviews.$inferSelect;

/**
 * Read access to the ingested `reviews` table.
 *
 * Rows are written by the collection pipeline; this repository never inserts or
 * invents reviews. Ordering is deterministic (`createdAt` descending, then `id`
 * ascending) so callers such as customer-theme extraction see a stable corpus.
 */
export class ReviewRepository {
  constructor(private readonly db: DatabaseClient) {}

  listByListing(listingId: string, limit?: number): ReviewRecord[] {
    return this.selectReviews(eq(reviews.listingId, listingId), limit);
  }

  listAll(limit?: number): ReviewRecord[] {
    return this.selectReviews(undefined, limit);
  }

  count(): number {
    const row = this.db.select({ value: count() }).from(reviews).get();
    return Number(row?.value ?? 0);
  }

  private selectReviews(condition: SQL | undefined, limit: number | undefined): ReviewRecord[] {
    let statement = this.db.select().from(reviews).$dynamic();
    if (condition !== undefined) {
      statement = statement.where(condition);
    }
    statement = statement.orderBy(desc(reviews.createdAt), asc(reviews.id));
    if (limit !== undefined) {
      statement = statement.limit(limit);
    }
    return statement.all().map(toReview);
  }
}

function toReview(row: ReviewRow): ReviewRecord {
  return {
    id: row.id,
    listingId: row.listingId,
    rating: row.rating,
    content: row.content,
    language: row.language ?? undefined,
    country: row.country ?? undefined,
    createdAt: row.createdAt,
    collectedAt: row.collectedAt,
    evidenceId: row.evidenceId ?? undefined,
  };
}
