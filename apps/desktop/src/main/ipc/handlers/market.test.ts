import {
  CompetitionAnalysisSchema,
  CustomerAnalysisSchema,
  MarketOverviewSchema,
} from '@product-intelligence/contracts';
import { describe, expect, it } from 'vitest';

import { createMarketIpcHandlers, type MarketListing } from './market';

const LISTINGS: MarketListing[] = [
  { id: 'l1', price: 10, currency: 'USD', sellerId: 's1' },
  { id: 'l2', price: 20, currency: 'USD', sellerId: 's1' },
  { id: 'l3', price: 30, currency: 'USD', sellerId: 's2' },
  { id: 'l4', price: 40, currency: 'EUR', sellerId: 's3' },
];

function handlersWith(listings: MarketListing[]) {
  return createMarketIpcHandlers({ listings: { list: () => listings } });
}

describe('market.getOverview', () => {
  it('derives counts and average price from persisted listings in the market currency', async () => {
    const overview = await handlersWith(LISTINGS)['market.getOverview']({ marketId: 'US' });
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
      keywordCount: 0,
      averagePrice: 20,
      confidence: 1,
    });
    expect(overview.warnings.join(' ')).toMatch(/local database, not platform-wide/);
    expect(overview.warnings.join(' ')).toMatch(/keywordCount is 0/);
  });

  it('resolves the UK alias to GB and reports an unavailable empty panel', async () => {
    const overview = await handlersWith(LISTINGS)['market.getOverview']({ marketId: 'uk' });
    expect(MarketOverviewSchema.parse(overview)).toEqual(overview);
    expect(overview.market).toMatchObject({ id: 'UK', countryCode: 'GB', currency: 'GBP' });
    expect(overview.available).toBe(false);
    expect(overview.listingCount).toBe(0);
    expect(overview.sellerCount).toBe(0);
    expect(overview.confidence).toBe(0);
    expect(overview).not.toHaveProperty('averagePrice');
    expect(overview.warnings.length).toBeGreaterThan(0);
  });

  it('rejects a market outside the documented country map', async () => {
    await expect(
      handlersWith(LISTINGS)['market.getOverview']({ marketId: 'JP' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', context: { reason: 'unsupported_market' } });
  });
});

describe('market.getTrends', () => {
  it('returns an empty array because no keyword observations are wired', async () => {
    await expect(handlersWith(LISTINGS)['market.getTrends']({ marketId: 'US' })).resolves.toEqual(
      [],
    );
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

describe('market.getCustomer', () => {
  it('returns an empty, explicitly unsupported analysis', async () => {
    const customer = await handlersWith(LISTINGS)['market.getCustomer']({ marketId: 'US' });
    expect(CustomerAnalysisSchema.parse(customer)).toEqual(customer);
    expect(customer).toMatchObject({
      segments: [],
      painPoints: [],
      motivations: [],
      confidence: 0,
    });
    expect(customer.warnings.join(' ')).toMatch(/no review repository is wired/);
  });
});
