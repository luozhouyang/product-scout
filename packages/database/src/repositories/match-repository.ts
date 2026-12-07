import { and, asc, eq, isNull, or } from 'drizzle-orm';

import type { ProductMatch } from '@product-intelligence/contracts';
import { newId } from '@product-intelligence/shared';

import type { DatabaseClient } from '../client.ts';
import { productMatches } from '../schema/index.ts';
import { nowIso } from './json.ts';

export interface ProductMatchInput {
  id?: string | undefined;
  sourceListingId: string;
  targetListingId: string;
  matchType: ProductMatch['matchType'];
  confidence: number;
  matchingMethod: ProductMatch['matchingMethod'];
  reviewedAt?: string | undefined;
  createdAt?: string | undefined;
}

export interface ListMatchesOptions {
  pendingOnly?: boolean | undefined;
  limit?: number | undefined;
}

type ProductMatchRow = typeof productMatches.$inferSelect;

/**
 * Product matches are proposals for human confirmation (Spec §10).
 *
 * Writing a match never sets `platform_listings.product_id`; merging is a
 * separate, reviewed action. A pair is unique per `(source, target, type)`, so
 * replaying the matcher updates the score instead of duplicating proposals.
 */
export class MatchRepository {
  constructor(private readonly db: DatabaseClient) {}

  upsert(input: ProductMatchInput): ProductMatch {
    assertMatch(input);

    const existing = this.findByPair(input.sourceListingId, input.targetListingId, input.matchType);

    if (existing !== undefined) {
      const row = this.db
        .update(productMatches)
        .set({
          confidence: input.confidence,
          matchingMethod: input.matchingMethod,
          ...(input.reviewedAt === undefined ? {} : { reviewedAt: input.reviewedAt }),
        })
        .where(eq(productMatches.id, existing.id))
        .returning()
        .get();

      return toMatch(row);
    }

    const row = this.db
      .insert(productMatches)
      .values({
        id: input.id ?? newId(),
        sourceListingId: input.sourceListingId,
        targetListingId: input.targetListingId,
        matchType: input.matchType,
        confidence: input.confidence,
        matchingMethod: input.matchingMethod,
        reviewedAt: input.reviewedAt ?? null,
        createdAt: input.createdAt ?? nowIso(),
      })
      .returning()
      .get();

    return toMatch(row);
  }

  insertMany(inputs: ProductMatchInput[]): ProductMatch[] {
    return inputs.map((input) => this.upsert(input));
  }

  findById(id: string): ProductMatch | undefined {
    const row = this.db.select().from(productMatches).where(eq(productMatches.id, id)).get();
    return row ? toMatch(row) : undefined;
  }

  findByPair(
    sourceListingId: string,
    targetListingId: string,
    matchType: ProductMatch['matchType'],
  ): ProductMatch | undefined {
    const row = this.db
      .select()
      .from(productMatches)
      .where(
        and(
          eq(productMatches.sourceListingId, sourceListingId),
          eq(productMatches.targetListingId, targetListingId),
          eq(productMatches.matchType, matchType),
        ),
      )
      .get();
    return row ? toMatch(row) : undefined;
  }

  listPending(limit = 100): ProductMatch[] {
    return this.db
      .select()
      .from(productMatches)
      .where(isNull(productMatches.reviewedAt))
      .orderBy(asc(productMatches.createdAt), asc(productMatches.id))
      .limit(limit)
      .all()
      .map(toMatch);
  }

  listForListing(listingId: string, options: ListMatchesOptions = {}): ProductMatch[] {
    const side = or(
      eq(productMatches.sourceListingId, listingId),
      eq(productMatches.targetListingId, listingId),
    );
    const where =
      options.pendingOnly === true ? and(side, isNull(productMatches.reviewedAt)) : side;

    return this.db
      .select()
      .from(productMatches)
      .where(where)
      .orderBy(asc(productMatches.createdAt), asc(productMatches.id))
      .limit(options.limit ?? 100)
      .all()
      .map(toMatch);
  }

  markReviewed(id: string, reviewedAt = nowIso()): ProductMatch | undefined {
    const row = this.db
      .update(productMatches)
      .set({ reviewedAt })
      .where(eq(productMatches.id, id))
      .returning()
      .get();
    return row === undefined ? undefined : toMatch(row);
  }
}

function assertMatch(input: ProductMatchInput): void {
  if (input.sourceListingId.trim().length === 0 || input.targetListingId.trim().length === 0) {
    throw new Error('product match requires both listing ids');
  }
  if (input.sourceListingId === input.targetListingId) {
    throw new Error('product match cannot reference the same listing twice');
  }
  if (!Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) {
    throw new Error('product match confidence must be between 0 and 1');
  }
}

function toMatch(row: ProductMatchRow): ProductMatch {
  return {
    id: row.id,
    sourceListingId: row.sourceListingId,
    targetListingId: row.targetListingId,
    matchType: row.matchType as ProductMatch['matchType'],
    confidence: row.confidence,
    matchingMethod: row.matchingMethod as ProductMatch['matchingMethod'],
    reviewedAt: row.reviewedAt ?? undefined,
  };
}
