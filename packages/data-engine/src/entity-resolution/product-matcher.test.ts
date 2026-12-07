import { describe, expect, it } from 'vitest';

import {
  ProductMatcher,
  attributeSimilarity,
  titleJaccard,
  tokenizeTitle,
  type MatchCandidate,
} from './product-matcher.ts';

function candidate(overrides: Partial<MatchCandidate> & { listingId: string }): MatchCandidate {
  return {
    title: '',
    ...overrides,
  };
}

const matcher = new ProductMatcher();

describe('title token similarity', () => {
  it('lowercases, removes punctuation and stop words', () => {
    expect(tokenizeTitle('The Botanical, Wall-Art Print!')).toEqual([
      'botanical',
      'wall',
      'art',
      'print',
    ]);
  });

  it('computes token Jaccard similarity', () => {
    expect(
      titleJaccard('Botanical Wall Art Print Poster Set', 'Botanical Wall Art Print Poster'),
    ).toBe(Math.round((5 / 6) * 1000) / 1000);
    expect(titleJaccard('', 'Botanical Wall Art')).toBe(0);
  });
});

describe('attribute similarity', () => {
  it('compares values on shared keys only', () => {
    expect(
      attributeSimilarity(
        { material: 'Paper', color: 'Green', size: 'A3' },
        { material: 'paper', color: 'green', frame: 'none' },
      ),
    ).toBe(1);
    expect(
      attributeSimilarity(
        { material: 'paper', color: 'green' },
        { material: 'metal', color: 'green' },
      ),
    ).toBe(0.5);
    expect(attributeSimilarity({}, { material: 'paper' })).toBeUndefined();
  });
});

describe('ProductMatcher.match', () => {
  it('marks identical platform-scoped external ids as the same product', () => {
    const matches = matcher.match(
      candidate({ listingId: 'l1', platform: 'etsy', externalId: 'p1', title: 'Ceramic mug' }),
      [candidate({ listingId: 'l2', platform: 'etsy', externalId: 'p1', title: 'Something else' })],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      sourceListingId: 'l1',
      targetListingId: 'l2',
      matchType: 'same_product',
      confidence: 1,
    });
  });

  it('does not treat a reused external id across platforms as a global identity', () => {
    const matches = matcher.match(
      candidate({ listingId: 'l1', platform: 'etsy', externalId: '123', title: 'Ceramic mug' }),
      [
        candidate({
          listingId: 'l2',
          platform: 'ebay',
          externalId: '123',
          title: 'Leather wallet',
        }),
      ],
    );

    expect(matches).toEqual([]);
  });

  it('matches similar titles with consistent attributes', () => {
    const matches = matcher.match(
      candidate({
        listingId: 'l1',
        platform: 'etsy',
        externalId: 'a',
        title: 'Botanical Wall Art Print Poster Set',
        attributes: { category: 'art-prints', material: 'paper', color: 'green' },
      }),
      [
        candidate({
          listingId: 'l2',
          platform: 'temu',
          externalId: 'b',
          title: 'Botanical Wall Art Print Poster',
          attributes: { category: 'art-prints', material: 'paper', color: 'green' },
        }),
      ],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      matchType: 'similar_product',
      confidence: expect.any(Number),
    });
    expect(matches[0]?.confidence).toBeGreaterThanOrEqual(0.55);
    expect(matches[0]?.confidence).toBeLessThanOrEqual(1);
  });

  it('does not match title-only candidates by default', () => {
    const matches = matcher.match(
      candidate({ listingId: 'l1', title: 'Botanical Wall Art Print Poster Set' }),
      [candidate({ listingId: 'l2', title: 'Botanical Wall Art Print Poster' })],
    );

    expect(matches).toEqual([]);
  });

  it('supports an explicit sparse-platform title-only opt-in with capped confidence', () => {
    const sparse = new ProductMatcher({ allowTitleOnlySimilarity: true });
    const matches = sparse.match(
      candidate({ listingId: 'l1', title: 'Botanical Wall Art Print Poster Set' }),
      [candidate({ listingId: 'l2', title: 'Botanical Wall Art Print Poster' })],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchType).toBe('similar_product');
    expect(matches[0]?.matchingMethod).toBe('text_similarity');
    expect(matches[0]?.confidence).toBeLessThanOrEqual(0.85);
    expect(matches[0]?.confidence).toBeLessThan(1);
  });

  it('rejects one- and two-token titles on the title-only path', () => {
    const sparse = new ProductMatcher({ allowTitleOnlySimilarity: true });

    expect(
      sparse.match(candidate({ listingId: 'l1', title: 'Wall Art' }), [
        candidate({ listingId: 'l2', title: 'Wall Art' }),
      ]),
    ).toEqual([]);
    expect(
      sparse.match(candidate({ listingId: 'l1', title: 'Wall Art Print' }), [
        candidate({ listingId: 'l2', title: 'Wall Art Print' }),
      ]),
    ).toHaveLength(1);
    expect(
      sparse.match(candidate({ listingId: 'l1', title: 'Poster' }), [
        candidate({ listingId: 'l2', title: 'Poster' }),
      ]),
    ).toEqual([]);
  });

  it('caps attribute-backed similarity below exact external-id confidence', () => {
    const matches = matcher.match(
      candidate({
        listingId: 'l1',
        title: 'Botanical Wall Art Print Poster Set',
        attributes: { material: 'paper', color: 'green' },
      }),
      [
        candidate({
          listingId: 'l2',
          title: 'Botanical Wall Art Print Poster Set',
          attributes: { material: 'paper', color: 'green' },
        }),
      ],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchType).toBe('similar_product');
    expect(matches[0]?.confidence).toBeLessThanOrEqual(0.95);
    expect(matches[0]?.confidence).toBeLessThan(1);
  });

  it('emits a capped concept instead of similar when attributes are unavailable but shared', () => {
    const matches = matcher.match(
      candidate({
        listingId: 'l1',
        title: 'Botanical Wall Art Print',
        category: 'art-prints',
      }),
      [
        candidate({
          listingId: 'l2',
          title: 'Botanical Wall Art Decor Frame',
          category: 'art-prints',
        }),
      ],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchType).toBe('same_product_concept');
    expect(matches[0]?.confidence).toBeLessThanOrEqual(0.65);
  });

  it('downgrades to a product concept when attributes conflict but the category matches', () => {
    const matches = matcher.match(
      candidate({
        listingId: 'l1',
        title: 'Botanical Wall Art Print Poster Set',
        attributes: { category: 'art-prints', material: 'paper', color: 'green' },
      }),
      [
        candidate({
          listingId: 'l2',
          title: 'Botanical Wall Art Print Poster',
          attributes: { category: 'art-prints', material: 'metal', color: 'black' },
        }),
      ],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ matchType: 'same_product_concept' });
    expect(matches[0]?.confidence).toBeLessThan(0.7);
  });

  it('never matches below the title threshold even with a shared category', () => {
    const matches = matcher.match(
      candidate({
        listingId: 'l1',
        title: 'Botanical Wall Art Print',
        attributes: { category: 'art-prints' },
      }),
      [
        candidate({
          listingId: 'l2',
          title: 'Leather Desk Organizer',
          attributes: { category: 'art-prints' },
        }),
      ],
    );

    expect(matches).toEqual([]);
  });

  it('never matches on empty identity', () => {
    expect(
      matcher.match(candidate({ listingId: 'l1', title: '   ' }), [
        candidate({ listingId: 'l2', title: '' }),
      ]),
    ).toEqual([]);
  });

  it('skips the source itself and orders candidates deterministically', () => {
    const source = candidate({
      listingId: 'source',
      title: 'Botanical Wall Art Print Poster Set',
      attributes: { material: 'paper', color: 'green' },
    });

    const matches = matcher.match(source, [
      candidate({ listingId: 'source', title: 'Botanical Wall Art Print Poster Set' }),
      candidate({
        listingId: 'b',
        title: 'Botanical Wall Art Print Poster',
        attributes: { material: 'paper', color: 'green' },
      }),
      candidate({
        listingId: 'a',
        title: 'Botanical Wall Art Print Poster',
        attributes: { material: 'paper', color: 'green' },
      }),
      candidate({ listingId: 'low', title: 'Ceramic mug' }),
    ]);

    expect(matches.map((match) => match.targetListingId)).toEqual(['a', 'b']);
    expect(
      matcher
        .match(source, [
          candidate({
            listingId: 'b',
            title: 'Botanical Wall Art Print Poster',
            attributes: { material: 'paper', color: 'green' },
          }),
          candidate({
            listingId: 'a',
            title: 'Botanical Wall Art Print Poster',
            attributes: { material: 'paper', color: 'green' },
          }),
        ])
        .map((match) => match.targetListingId),
    ).toEqual(['a', 'b']);
  });

  it('honors maxResults without changing the deterministic order', () => {
    const limited = new ProductMatcher({ maxResults: 1 });
    const matches = limited.match(
      candidate({
        listingId: 'source',
        title: 'Botanical Wall Art Print Poster Set',
        attributes: { material: 'paper' },
      }),
      [
        candidate({
          listingId: 'a',
          title: 'Botanical Wall Art Print Poster',
          attributes: { material: 'paper' },
        }),
        candidate({
          listingId: 'b',
          title: 'Botanical Wall Art Print',
          attributes: { material: 'paper' },
        }),
      ],
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.targetListingId).toBe('a');
  });

  it('requires both title and attribute thresholds for a similar product', () => {
    const matches = matcher.match(
      candidate({
        listingId: 'l1',
        title: 'Botanical Wall Art Print Poster Set',
        attributes: { material: 'paper', color: 'green' },
      }),
      [
        candidate({
          listingId: 'l2',
          title: 'Botanical Wall Art Print Poster',
          attributes: { material: 'metal', color: 'black' },
        }),
      ],
    );

    expect(matches).toEqual([]);
  });
});
