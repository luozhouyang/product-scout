import { describe, expect, it } from 'vitest';

import { clusterListings, jaccardSimilarity, normalizeTokens } from './clustering.ts';

describe('normalizeTokens', () => {
  it('lowercases, strips punctuation, drops stopwords and singularizes', () => {
    expect(normalizeTokens('Minimalist Botanical Wall-Art Prints')).toEqual([
      'minimalist',
      'botanical',
      'wall',
      'art',
      'print',
    ]);
  });

  it('handles plural forms with simple suffix rules', () => {
    expect(normalizeTokens('berry necklaces, boxes and glass')).toEqual([
      'berry',
      'necklace',
      'box',
      'glass',
    ]);
  });
});

describe('jaccardSimilarity', () => {
  it('returns 1 for identical token sets', () => {
    expect(jaccardSimilarity(new Set(['a', 'b']), new Set(['a', 'b']))).toBe(1);
  });

  it('returns 0 when either set is empty', () => {
    expect(jaccardSimilarity(new Set(), new Set(['a']))).toBe(0);
  });

  it('computes the intersection over union', () => {
    expect(jaccardSimilarity(new Set(['a', 'b', 'c']), new Set(['b', 'c', 'd']))).toBeCloseTo(
      2 / 4,
    );
  });
});

describe('clusterListings', () => {
  it('returns clusters in first-seen listing order', () => {
    const clusters = clusterListings([
      { id: '1', title: 'botanical wall art minimalist print' },
      { id: '2', title: 'industrial metal desk lamp' },
      { id: '3', title: 'minimalist botanical wall art print' },
    ]);

    expect(clusters.map((cluster) => cluster.listingIds)).toEqual([['1', '3'], ['2']]);
  });

  it('keeps isolated listings as singleton clusters by default', () => {
    const clusters = clusterListings([
      { id: '1', title: 'minimalist botanical wall art print' },
      { id: '2', title: 'botanical wall art minimalist print' },
      { id: '3', title: 'industrial metal desk lamp' },
    ]);

    expect(clusters).toHaveLength(2);
    expect(clusters[1]?.listingIds).toEqual(['3']);
  });

  it('returns an empty list for empty input', () => {
    expect(clusterListings([])).toEqual([]);
  });

  it('applies the similarity threshold', () => {
    const clusters = clusterListings(
      [
        { id: '1', title: 'ceramic coffee mug' },
        { id: '2', title: 'ceramic coffee mug with lid' },
        { id: '3', title: 'ceramic plant pot' },
      ],
      { threshold: 0.8, minClusterSize: 2 },
    );

    expect(clusters).toEqual([]);
  });

  it('filters clusters below the minimum cluster size when requested', () => {
    const clusters = clusterListings(
      [
        { id: '1', title: 'minimalist botanical wall art print' },
        { id: '2', title: 'botanical wall art minimalist print' },
        { id: '3', title: 'industrial metal desk lamp' },
      ],
      { minClusterSize: 2 },
    );

    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.listingIds).toEqual(['1', '2']);
  });

  it('exposes deterministic cluster ids and labels', () => {
    const clusters = clusterListings([
      { id: '1', title: 'minimalist botanical wall art print' },
      { id: '2', title: 'botanical wall art minimalist print' },
    ]);

    expect(clusters[0]?.id).toBe('cluster:minimalist-botanical-wall-art-print');
    expect(clusters[0]?.label).toBe('minimalist botanical wall art print');
    expect(clusters[0]?.keywords).toEqual(['art', 'botanical', 'minimalist', 'print', 'wall']);
  });

  it('falls back to the default threshold when it is not finite', () => {
    const listings = [
      { id: '1', title: 'minimalist botanical wall art print' },
      { id: '2', title: 'botanical wall art minimalist print' },
      { id: '3', title: 'industrial metal desk lamp' },
    ];

    expect(clusterListings(listings, { threshold: Number.NaN })).toEqual(clusterListings(listings));
  });

  it('clamps the threshold into the 0..1 range', () => {
    const listings = [
      { id: '1', title: 'minimalist botanical wall art print' },
      { id: '2', title: 'botanical wall art minimalist print' },
      { id: '3', title: 'industrial metal desk lamp' },
    ];

    const merged = clusterListings(listings, { threshold: -5 });
    expect(merged).toHaveLength(1);
    expect(merged[0]?.listingIds).toEqual(['1', '2', '3']);

    const exactMatchOnly = clusterListings(listings, { threshold: 5 });
    expect(exactMatchOnly.map((cluster) => cluster.listingIds)).toEqual([['1', '2'], ['3']]);
  });

  it('normalizes an invalid minimum cluster size', () => {
    const listings = [
      { id: '1', title: 'minimalist botanical wall art print' },
      { id: '2', title: 'botanical wall art minimalist print' },
      { id: '3', title: 'industrial metal desk lamp' },
    ];

    expect(clusterListings(listings, { minClusterSize: Number.NaN })).toHaveLength(2);
    expect(clusterListings(listings, { minClusterSize: -2 })).toHaveLength(2);
    expect(clusterListings(listings, { minClusterSize: 2.9 })).toHaveLength(1);
  });
});
