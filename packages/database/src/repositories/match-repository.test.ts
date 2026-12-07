import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDatabase } from '../client.ts';
import { MatchRepository } from './match-repository.ts';

let handle: ReturnType<typeof createDatabase>;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
});

afterEach(() => {
  handle.close();
});

describe('MatchRepository', () => {
  it('keeps one pending proposal per listing pair and match type', () => {
    const matches = new MatchRepository(handle.db);

    const first = matches.upsert({
      id: 'match-1',
      sourceListingId: 'listing-1',
      targetListingId: 'listing-2',
      matchType: 'similar_product',
      confidence: 0.72,
      matchingMethod: 'text_similarity',
      createdAt: '2026-12-07T00:00:00.000Z',
    });
    const replay = matches.upsert({
      id: 'match-2',
      sourceListingId: 'listing-1',
      targetListingId: 'listing-2',
      matchType: 'similar_product',
      confidence: 0.81,
      matchingMethod: 'attribute',
      createdAt: '2026-12-08T00:00:00.000Z',
    });

    expect(replay.id).toBe(first.id);
    expect(replay.confidence).toBe(0.81);
    expect(replay.matchingMethod).toBe('attribute');
    expect(matches.listPending()).toHaveLength(1);
  });

  it('stores different match types for the same pair separately', () => {
    const matches = new MatchRepository(handle.db);

    matches.upsert({
      id: 'match-1',
      sourceListingId: 'listing-1',
      targetListingId: 'listing-2',
      matchType: 'similar_product',
      confidence: 0.7,
      matchingMethod: 'text_similarity',
    });
    matches.upsert({
      id: 'match-2',
      sourceListingId: 'listing-1',
      targetListingId: 'listing-2',
      matchType: 'same_product_concept',
      confidence: 0.5,
      matchingMethod: 'attribute',
    });

    expect(matches.listPending()).toHaveLength(2);
    expect(matches.findByPair('listing-1', 'listing-2', 'same_product_concept')?.id).toBe(
      'match-2',
    );
  });

  it('lists proposals for either side and records manual review', () => {
    const matches = new MatchRepository(handle.db);

    matches.insertMany([
      {
        id: 'match-1',
        sourceListingId: 'listing-1',
        targetListingId: 'listing-2',
        matchType: 'similar_product',
        confidence: 0.7,
        matchingMethod: 'text_similarity',
      },
      {
        id: 'match-2',
        sourceListingId: 'listing-3',
        targetListingId: 'listing-1',
        matchType: 'same_product_concept',
        confidence: 0.5,
        matchingMethod: 'attribute',
      },
    ]);

    expect(matches.listForListing('listing-1')).toHaveLength(2);
    expect(matches.listForListing('listing-1', { pendingOnly: true })).toHaveLength(2);

    const reviewed = matches.markReviewed('match-1', '2026-12-07T12:00:00.000Z');

    expect(reviewed?.reviewedAt).toBe('2026-12-07T12:00:00.000Z');
    expect(matches.listPending()).toHaveLength(1);
    expect(matches.listForListing('listing-1', { pendingOnly: true })).toHaveLength(1);
    expect(matches.markReviewed('missing')).toBeUndefined();
  });

  it('does not clear an earlier review when a proposal is re-observed', () => {
    const matches = new MatchRepository(handle.db);

    matches.upsert({
      id: 'match-1',
      sourceListingId: 'listing-1',
      targetListingId: 'listing-2',
      matchType: 'similar_product',
      confidence: 0.7,
      matchingMethod: 'text_similarity',
    });
    matches.markReviewed('match-1', '2026-12-07T12:00:00.000Z');

    matches.upsert({
      id: 'match-2',
      sourceListingId: 'listing-1',
      targetListingId: 'listing-2',
      matchType: 'similar_product',
      confidence: 0.75,
      matchingMethod: 'attribute',
    });

    expect(matches.findById('match-1')).toMatchObject({
      confidence: 0.75,
      reviewedAt: '2026-12-07T12:00:00.000Z',
    });
  });
});
