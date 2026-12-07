import { describe, expect, it } from 'vitest';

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
    expect(() => registry.registerMarketplace(connector)).toThrow(/already registered/);
    expect(registry.listMarketplaces()).toEqual(['etsy']);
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
});
