import { ConnectorRegistry, unsupported } from '@product-intelligence/connector-sdk';
import { describe, expect, it } from 'vitest';

/**
 * Extension-point regression: registering a marketplace connector must not
 * require changes to the analysis, scoring or profit packages. The connector
 * may declare unsupported capabilities; those stay explicit instead of being
 * replaced with inferred data.
 */
describe('connector extension point', () => {
  it('registers a new marketplace without changing analysis engines', async () => {
    const registry = new ConnectorRegistry();
    const amazon = {
      id: 'amazon',
      platform: 'amazon',
      capabilities: {
        searchProducts: true,
        getProductDetail: true,
        getSellerDetail: false,
        getReviews: false,
        getSearchMetrics: false,
        getSalesMetrics: false,
      },
      searchProducts: async () => unsupported('amazon', 'searchProducts'),
      getProductDetail: async () => unsupported('amazon', 'getProductDetail'),
    };

    registry.registerMarketplace(amazon);

    expect(registry.listMarketplaces()).toContain('amazon');
    expect(registry.getMarketplace('amazon')).toBe(amazon);

    const reviews = await registry.getMarketplace('amazon')?.getReviews?.({
      listingExternalId: '1',
    });
    expect(reviews).toBeUndefined();

    const salesMetrics = unsupported('amazon', 'getSalesMetrics');
    expect(salesMetrics.status).toBe('unsupported');
    expect(salesMetrics.data).toBeUndefined();
    expect(salesMetrics.source).toMatchObject({
      connectorId: 'amazon',
      sourceType: 'marketplace',
    });
  });
});
