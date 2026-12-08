import { describe, expect, it } from 'vitest';

import type { ConsumerResearchConnector, SourcingConnector, TrendConnector } from './index.ts';
import {
  ConnectorRegistry,
  computeRetryDelayMs,
  failed,
  partial,
  rateLimited,
  success,
  unavailable,
  unsupported,
} from './index.ts';

const trendConnector = {
  id: 'google-trends',
  source: 'google_trends',
  rateLimit: { requestsPerMinute: 60, burst: 5 },
  searchKeywords: async () => unsupported('google-trends', 'searchKeywords'),
  getTrendHistory: async () => unsupported('google-trends', 'getTrendHistory'),
} satisfies TrendConnector;

const sourcingConnector = {
  id: 'alibaba',
  source: 'alibaba',
  rateLimit: { requestsPerMinute: 30, burst: 3 },
  searchSuppliers: async () => unsupported('alibaba', 'searchSuppliers'),
  getSupplierQuote: async () => unsupported('alibaba', 'getSupplierQuote'),
} satisfies SourcingConnector;

const consumerResearchConnector = {
  id: 'reddit',
  source: 'reddit',
  capabilities: { searchDiscussions: true },
  rateLimit: { requestsPerMinute: 20, burst: 2 },
  searchDiscussions: async () => unsupported('reddit', 'searchDiscussions'),
} satisfies ConsumerResearchConnector;

describe('connector-sdk', () => {
  it('registers and retrieves a marketplace connector', () => {
    const registry = new ConnectorRegistry();
    const connector = {
      id: 'etsy',
      platform: 'etsy',
      capabilities: {
        searchProducts: true,
        getProductDetail: true,
        getSellerDetail: false,
        getReviews: true,
        getSearchMetrics: false,
        getSalesMetrics: false,
      },
      searchProducts: async () => unsupported('etsy', 'searchProducts'),
      getProductDetail: async () => unsupported('etsy', 'getProductDetail'),
    };
    registry.registerMarketplace(connector);
    expect(registry.getMarketplace('etsy')?.platform).toBe('etsy');
    expect(registry.listMarketplaces()).toEqual(['etsy']);
  });

  it('does not disguise unsupported as empty success', () => {
    const result = unsupported('etsy', 'getSalesMetrics');
    expect(result.status).toBe('unsupported');
    expect(result.data).toBeUndefined();
    expect(result.error?.retryable).toBe(false);
  });

  it('rejects duplicate marketplace registration', () => {
    const registry = new ConnectorRegistry();
    const connector = {
      id: 'etsy',
      platform: 'etsy',
      capabilities: {
        searchProducts: true,
        getProductDetail: true,
        getSellerDetail: false,
        getReviews: false,
        getSearchMetrics: false,
        getSalesMetrics: false,
      },
      searchProducts: async () => unsupported('etsy', 'searchProducts'),
      getProductDetail: async () => unsupported('etsy', 'getProductDetail'),
    };
    registry.registerMarketplace(connector);
    const duplicate = { ...connector, id: 'etsy-duplicate' };
    expect(() => registry.registerMarketplace(duplicate)).toThrow(/already registered/);
    expect(registry.listMarketplaces()).toEqual(['etsy']);
    expect(registry.getMarketplace('etsy')).toBe(connector);
  });

  it('registers sourcing, trend and consumer research connectors by source', () => {
    const registry = new ConnectorRegistry();

    registry.registerSourcing(sourcingConnector);
    registry.registerTrend(trendConnector);
    registry.registerConsumerResearch(consumerResearchConnector);

    expect(registry.getSourcing('alibaba')).toBe(sourcingConnector);
    expect(registry.listSourcing()).toEqual(['alibaba']);
    expect(registry.getTrend('google_trends')).toBe(trendConnector);
    expect(registry.listTrends()).toEqual(['google_trends']);
    expect(registry.getConsumerResearch('reddit')).toBe(consumerResearchConnector);
    expect(registry.listConsumerResearch()).toEqual(['reddit']);

    expect(registry.getSourcing('missing')).toBeUndefined();
    expect(registry.getTrend('missing')).toBeUndefined();
    expect(registry.getConsumerResearch('missing')).toBeUndefined();
  });

  it('rejects duplicate sourcing, trend and consumer research registration', () => {
    const registry = new ConnectorRegistry();
    registry.registerSourcing(sourcingConnector);
    registry.registerTrend(trendConnector);
    registry.registerConsumerResearch(consumerResearchConnector);

    expect(() => registry.registerSourcing({ ...sourcingConnector, id: 'alibaba-2' })).toThrow(
      /Sourcing connector already registered/,
    );
    expect(() => registry.registerTrend({ ...trendConnector, id: 'google-trends-2' })).toThrow(
      /Trend connector already registered/,
    );
    expect(() =>
      registry.registerConsumerResearch({ ...consumerResearchConnector, id: 'reddit-2' }),
    ).toThrow(/Consumer research connector already registered/);

    expect(registry.getSourcing('alibaba')).toBe(sourcingConnector);
    expect(registry.getTrend('google_trends')).toBe(trendConnector);
    expect(registry.getConsumerResearch('reddit')).toBe(consumerResearchConnector);
  });

  it('keeps source metadata and status on success and partial results', () => {
    const retrievedAt = '2026-12-07T00:00:00.000Z';
    const successResult = success('etsy', [{ externalId: '1' }], {
      sourceType: 'marketplace',
      sourceUrl: 'https://www.etsy.com/listing/1',
      retrievedAt,
    });
    expect(successResult.status).toBe('success');
    expect(successResult.data).toEqual([{ externalId: '1' }]);
    expect(successResult.source).toEqual({
      connectorId: 'etsy',
      sourceType: 'marketplace',
      sourceUrl: 'https://www.etsy.com/listing/1',
      retrievedAt,
    });
    expect(successResult.error).toBeUndefined();

    const partialResult = partial('etsy', [{ externalId: '1' }], {
      sourceType: 'marketplace',
      retrievedAt,
      metadata: { completeness: 0.5, warnings: ['missing reviews'] },
    });
    expect(partialResult.status).toBe('partial');
    expect(partialResult.metadata?.completeness).toBe(0.5);
    expect(partialResult.metadata?.warnings).toEqual(['missing reviews']);
  });

  it('maps unavailable, rate limited and failed to distinct errors', () => {
    const unavailableResult = unavailable('etsy');
    expect(unavailableResult.status).toBe('unavailable');
    expect(unavailableResult.data).toBeUndefined();
    expect(unavailableResult.error?.code).toBe('CONNECTOR_UNAVAILABLE');
    expect(unavailableResult.error?.retryable).toBe(true);

    const unavailableOverride = unavailable('etsy', 'credentials missing', {
      retryable: false,
    });
    expect(unavailableOverride.error?.retryable).toBe(false);

    const rateLimitedResult = rateLimited('etsy', 1500);
    expect(rateLimitedResult.status).toBe('rate_limited');
    expect(rateLimitedResult.data).toBeUndefined();
    expect(rateLimitedResult.error?.code).toBe('RATE_LIMITED');
    expect(rateLimitedResult.error?.retryable).toBe(true);
    expect(rateLimitedResult.error?.message).toContain('1500');

    const failedResult = failed('etsy', 'extraction crashed');
    expect(failedResult.status).toBe('failed');
    expect(failedResult.data).toBeUndefined();
    expect(failedResult.error).toEqual({
      code: 'CONNECTOR_FAILED',
      message: 'extraction crashed',
      retryable: false,
    });
  });

  it('computes a retry delay from the rate limit metadata', () => {
    expect(computeRetryDelayMs({ requestsPerMinute: 60, burst: 1 })).toBe(1000);
    expect(computeRetryDelayMs({ requestsPerMinute: 60, burst: 1, retryAfterMs: 2500 })).toBe(2500);
    expect(computeRetryDelayMs({ requestsPerMinute: 60, burst: 1 }, 2)).toBe(2000);
  });

  it('locks trend, sourcing and consumer research signatures', () => {
    expect(trendConnector.id).toBe('google-trends');
    expect(trendConnector.rateLimit?.requestsPerMinute).toBe(60);
    expect(sourcingConnector.id).toBe('alibaba');
    expect(sourcingConnector.rateLimit?.burst).toBe(3);
    expect(consumerResearchConnector.capabilities.searchDiscussions).toBe(true);
    expect(consumerResearchConnector.rateLimit?.requestsPerMinute).toBe(20);
  });
});
