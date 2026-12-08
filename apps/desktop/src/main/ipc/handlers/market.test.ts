import {
  CompetitionAnalysisSchema,
  CustomerAnalysisSchema,
  MarketOverviewSchema,
} from '@product-intelligence/contracts';
import type { TrendObservation } from '@product-intelligence/contracts';
import { describe, expect, it } from 'vitest';

import {
  createMarketIpcHandlers,
  type MarketKeywordSource,
  type MarketListing,
  type MarketReview,
  type MarketReviewSource,
} from './market';

const LISTINGS: MarketListing[] = [
  { id: 'l1', price: 10, currency: 'USD', sellerId: 's1' },
  { id: 'l2', price: 20, currency: 'USD', sellerId: 's1' },
  { id: 'l3', price: 30, currency: 'USD', sellerId: 's2' },
  { id: 'l4', price: 40, currency: 'EUR', sellerId: 's3' },
];

const NO_KEYWORDS: MarketKeywordSource = {
  countKeywords: () => 0,
  listTrends: () => [],
};

const NO_REVIEWS: MarketReviewSource = {
  count: () => 0,
  listAll: () => [],
};

interface HandlerDependencies {
  reviews?: MarketReviewSource;
  keywords?: MarketKeywordSource;
}

function handlersWith(listings: MarketListing[], dependencies: HandlerDependencies = {}) {
  return createMarketIpcHandlers({
    listings: { list: () => listings },
    reviews: dependencies.reviews ?? NO_REVIEWS,
    keywords: dependencies.keywords ?? NO_KEYWORDS,
  });
}

const TRENDS: TrendObservation[] = [
  {
    id: 'trend-1',
    keywordId: 'kw-1',
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2026-12-31T00:00:00.000Z',
    value: 42.5,
    sourceId: 'google_trends',
  },
  {
    id: 'trend-2',
    keywordId: 'kw-2',
    periodStart: '2026-11-01T00:00:00.000Z',
    periodEnd: '2026-11-30T00:00:00.000Z',
    value: 30,
    sourceId: 'google_trends',
    evidenceId: 'ev-trend-2',
  },
];

function keywordsSource(
  options: {
    marketCounts?: Record<string, number>;
    trends?: TrendObservation[];
    onListTrends?: (query: {
      keywordIds?: readonly string[] | undefined;
      limit?: number | undefined;
    }) => void;
  } = {},
): MarketKeywordSource {
  const counts = options.marketCounts ?? {};
  return {
    countKeywords: (marketId) =>
      marketId === undefined
        ? Object.values(counts).reduce((sum, value) => sum + value, 0)
        : (counts[marketId] ?? 0),
    listTrends: (query) => {
      options.onListTrends?.(query);
      let trends = options.trends ?? [];
      if (query.keywordIds !== undefined) {
        const ids = new Set(query.keywordIds);
        trends = trends.filter((trend) => ids.has(trend.keywordId));
      }
      return query.limit === undefined ? trends : trends.slice(0, query.limit);
    },
  };
}

function reviewsSource(reviews: MarketReview[]): MarketReviewSource {
  return {
    count: () => reviews.length,
    listAll: (limit) => (limit === undefined ? reviews : reviews.slice(0, limit)),
  };
}

describe('market.getOverview', () => {
  it('derives counts and average price from persisted listings in the market currency', async () => {
    const overview = await handlersWith(LISTINGS, {
      keywords: keywordsSource({ marketCounts: { US: 3, DE: 2 } }),
    })['market.getOverview']({ marketId: 'US' });
    expect(MarketOverviewSchema.parse(overview)).toEqual(overview);

    expect(overview.market).toMatchObject({
      id: 'US',
      countryCode: 'US',
      currency: 'USD',
      name: 'United States',
    });
    expect(overview).toMatchObject({
      available: true,
      listingCount: 3,
      sellerCount: 2,
      keywordCount: 3,
      averagePrice: 20,
      confidence: 1,
    });
    expect(overview.warnings.join(' ')).toMatch(/local database, not platform-wide/);
    expect(overview.warnings.join(' ')).toMatch(/not search-volume observations/);
  });

  it('falls back to the country code for the UK alias and reports an unavailable empty panel', async () => {
    const overview = await handlersWith(LISTINGS, {
      keywords: keywordsSource({ marketCounts: { GB: 2 } }),
    })['market.getOverview']({ marketId: 'uk' });
    expect(MarketOverviewSchema.parse(overview)).toEqual(overview);
    expect(overview.market).toMatchObject({ id: 'UK', countryCode: 'GB', currency: 'GBP' });
    expect(overview.available).toBe(false);
    expect(overview.listingCount).toBe(0);
    expect(overview.sellerCount).toBe(0);
    expect(overview.keywordCount).toBe(2);
    expect(overview.confidence).toBe(0);
    expect(overview).not.toHaveProperty('averagePrice');
    expect(overview.warnings.length).toBeGreaterThan(0);
  });

  it('warns honestly when keywords exist but none are tagged for the market', async () => {
    const overview = await handlersWith(LISTINGS, {
      keywords: keywordsSource({ marketCounts: { DE: 4 } }),
    })['market.getOverview']({ marketId: 'US' });

    expect(overview.keywordCount).toBe(0);
    expect(overview.warnings.join(' ')).toMatch(
      /4 keyword\(s\) are persisted but none are tagged with market US/,
    );
  });

  it('warns when keyword storage is not wired', async () => {
    const overview = await handlersWith(LISTINGS)['market.getOverview']({ marketId: 'US' });

    expect(overview.keywordCount).toBe(0);
    expect(overview.warnings.join(' ')).toMatch(/No keywords are persisted; keywordCount is 0/);
  });

  it('rejects a market outside the documented country map', async () => {
    await expect(
      handlersWith(LISTINGS)['market.getOverview']({ marketId: 'JP' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', context: { reason: 'unsupported_market' } });
  });
});

describe('market.getTrends', () => {
  it('returns persisted trend observations and forwards keywordIds and limit', async () => {
    const queries: {
      keywordIds?: readonly string[] | undefined;
      limit?: number | undefined;
    }[] = [];
    const trends = await handlersWith(LISTINGS, {
      keywords: keywordsSource({
        trends: TRENDS,
        onListTrends: (query) => queries.push(query),
      }),
    })['market.getTrends']({ marketId: 'US', keywordIds: ['kw-1'], limit: 1 });

    expect(trends).toEqual([TRENDS[0]]);
    expect(queries).toEqual([{ keywordIds: ['kw-1'], limit: 1 }]);
  });

  it('returns every persisted trend when no keyword filter is supplied', async () => {
    await expect(
      handlersWith(LISTINGS, { keywords: keywordsSource({ trends: TRENDS }) })['market.getTrends']({
        marketId: 'US',
      }),
    ).resolves.toEqual(TRENDS);
  });

  it('returns an empty array when there is no keyword storage or no persisted trend', async () => {
    await expect(handlersWith(LISTINGS)['market.getTrends']({ marketId: 'US' })).resolves.toEqual(
      [],
    );
    await expect(
      handlersWith(LISTINGS, { keywords: keywordsSource() })['market.getTrends']({
        marketId: 'US',
      }),
    ).resolves.toEqual([]);
  });
});

describe('market.getCompetition', () => {
  it('groups persisted listings by seller and reports listing-share concentration', async () => {
    const competition = await handlersWith(LISTINGS)['market.getCompetition']({ marketId: 'US' });
    expect(CompetitionAnalysisSchema.parse(competition)).toEqual(competition);

    expect(competition.competitorCount).toBe(2);
    expect(competition.averagePrice).toBe(20);
    expect(competition.priceRange).toEqual({ minimum: 10, maximum: 30 });
    // Shares 2/3 and 1/3 → HHI 5/9, kept on the contract's 0–1 scale.
    expect(competition.sellerConcentration).toBeCloseTo(5 / 9, 6);
    expect(competition.confidence).toBe(1);
    expect(competition.warnings.join(' ')).toMatch(/not sales share/);
  });

  it('reports zeros with warnings when no listing matches the market', async () => {
    const competition = await handlersWith([])['market.getCompetition']({ marketId: 'US' });
    expect(CompetitionAnalysisSchema.parse(competition)).toEqual(competition);
    expect(competition).toMatchObject({
      competitorCount: 0,
      sellerConcentration: 0,
      confidence: 0,
    });
    expect(competition).not.toHaveProperty('averagePrice');
    expect(competition).not.toHaveProperty('priceRange');
    expect(competition.warnings.length).toBeGreaterThan(0);
  });

  it('warns that niche filtering is not available', async () => {
    const competition = await handlersWith(LISTINGS)['market.getCompetition']({
      marketId: 'US',
      nicheId: 'niche-1',
    });
    expect(competition.warnings.join(' ')).toMatch(/nicheId is not stored on listings/);
  });
});

const REVIEWS: MarketReview[] = [
  { id: 'r1', rating: 5, content: 'Soft and warm material', evidenceId: 'ev-1' },
  { id: 'r2', rating: 4, content: 'Soft and warm gift', evidenceId: 'ev-2' },
  { id: 'r3', rating: 2, content: 'Thin material ripped', evidenceId: 'ev-3' },
  { id: 'r4', rating: 1, content: 'Thin material again', evidenceId: 'ev-4' },
];

describe('market.getCustomer', () => {
  it('derives evidence-backed segments from repeated review themes', async () => {
    const customer = await handlersWith(LISTINGS, {
      reviews: reviewsSource(REVIEWS),
    })['market.getCustomer']({ marketId: 'US' });
    expect(CustomerAnalysisSchema.parse(customer)).toEqual(customer);

    expect(customer.segments.length).toBe(1);
    expect(customer.segments[0]?.name).toBe('Review-driven customer segment');
    expect(customer.segments[0]).not.toHaveProperty('share');
    expect(customer.painPoints).toContain('thin material');
    expect(customer.motivations).toEqual([]);
    expect(customer.confidence).toBeGreaterThan(0);
    expect(customer.warnings.join(' ')).not.toMatch(/No persisted reviews/);
  });

  it('returns an empty analysis with an explicit warning when no review is persisted', async () => {
    const customer = await handlersWith(LISTINGS)['market.getCustomer']({ marketId: 'US' });
    expect(CustomerAnalysisSchema.parse(customer)).toEqual(customer);
    expect(customer).toMatchObject({
      segments: [],
      painPoints: [],
      motivations: [],
      confidence: 0,
    });
    expect(customer.warnings.join(' ')).toMatch(/No persisted reviews/);
  });

  it('does not invent themes from reviews without evidence ids', async () => {
    const customer = await handlersWith(LISTINGS, {
      reviews: reviewsSource([
        { id: 'r1', rating: 5, content: 'Soft and warm material' },
        { id: 'r2', rating: 4, content: 'Soft and warm gift' },
      ]),
    })['market.getCustomer']({ marketId: 'US' });

    expect(customer.segments).toEqual([]);
    expect(customer.painPoints).toEqual([]);
    expect(customer.motivations).toEqual([]);
    expect(customer.confidence).toBe(0);
    expect(customer.warnings.join(' ')).toMatch(/carry no evidence id/);
  });

  it('warns that niche filtering is not available for reviews', async () => {
    const customer = await handlersWith(LISTINGS, {
      reviews: reviewsSource(REVIEWS),
    })['market.getCustomer']({ marketId: 'US', nicheId: 'niche-1' });

    expect(customer.warnings.join(' ')).toMatch(/nicheId is not stored on reviews/);
  });

  it('reports review storage as unavailable when it is not wired', async () => {
    const customer = await createMarketIpcHandlers({
      listings: { list: () => LISTINGS },
    })['market.getCustomer']({ marketId: 'US' });

    expect(customer).toMatchObject({
      segments: [],
      painPoints: [],
      motivations: [],
      confidence: 0,
    });
    expect(customer.warnings.join(' ')).toMatch(/Review storage is not wired/);
  });
});
