import { ConnectorRegistry } from '@product-intelligence/connector-sdk';
import type {
  CollectResultPayload,
  ListingDetail,
  NormalizedListing,
  NormalizedReview,
  SellerDetail,
} from '@product-intelligence/contracts';
import { describe, expect, it } from 'vitest';

import {
  CollectionGatewayError,
  createExtensionCollectionGateway,
  type CollectionGateway,
  type CollectionGatewayRequest,
} from './collection-gateway.ts';
import { EtsyConnector } from './etsy/connector.ts';
import { registerMarketplaceConnectors } from './register.ts';
import { TemuConnector } from './temu/connector.ts';

const NOW = '2026-12-07T00:00:00.000Z';
const ETSY_SEARCH_URL = 'https://www.etsy.com/search?q=wall%20art';
const TEMU_SEARCH_URL = 'https://www.temu.com/search_result.html?search_key=wall%20art';

function collectPayload(overrides: Partial<CollectResultPayload> = {}): CollectResultPayload {
  return {
    taskId: 'task-1',
    platform: 'etsy',
    pageUrl: ETSY_SEARCH_URL,
    records: [],
    extractedAt: NOW,
    warnings: [],
    ...overrides,
  };
}

function listing(overrides: Partial<NormalizedListing> = {}): NormalizedListing {
  return {
    platform: 'etsy',
    externalId: 'listing-1',
    title: 'Handmade ceramic mug',
    url: 'https://www.etsy.com/listing/1/handmade-ceramic-mug',
    price: { amount: 24, currency: 'USD' },
    images: [],
    attributes: {},
    source: {
      sourceUrl: ETSY_SEARCH_URL,
      collectedAt: NOW,
      extractionMethod: 'dom-selector',
    },
    ...overrides,
  };
}

function listingDetail(overrides: Partial<ListingDetail> = {}): ListingDetail {
  return {
    id: 'etsy-listing-listing-1',
    platform: 'etsy',
    externalId: 'listing-1',
    url: 'https://www.etsy.com/listing/1/handmade-ceramic-mug',
    title: 'Handmade ceramic mug',
    imageUrls: [],
    images: [],
    attributes: {},
    firstSeenAt: NOW,
    lastSeenAt: NOW,
    ...overrides,
  };
}

function sellerDetail(overrides: Partial<SellerDetail> = {}): SellerDetail {
  return {
    id: 'etsy-seller-shop-1',
    platform: 'etsy',
    externalId: 'shop-1',
    name: 'Clay Studio',
    shopUrl: 'https://www.etsy.com/shop/shop-1',
    metadata: {},
    ...overrides,
  };
}

function review(overrides: Partial<NormalizedReview> = {}): NormalizedReview {
  return {
    id: 'etsy-review-review-1',
    listingId: 'listing-1',
    externalId: 'review-1',
    rating: 5,
    content: 'Lovely mug',
    createdAt: NOW,
    collectedAt: NOW,
    ...overrides,
  };
}

function gatewayReturning(result: CollectResultPayload): {
  gateway: CollectionGateway;
  calls: CollectionGatewayRequest[];
} {
  const calls: CollectionGatewayRequest[] = [];
  return {
    gateway: {
      async collect(input): Promise<CollectResultPayload> {
        calls.push(input);
        return result;
      },
    },
    calls,
  };
}

function failingGateway(error: unknown): CollectionGateway {
  return {
    async collect(): Promise<CollectResultPayload> {
      throw error;
    },
  };
}

describe('marketplace connector capabilities', () => {
  it('declares only capabilities backed by the extension adapters', () => {
    const { gateway } = gatewayReturning(collectPayload());

    expect(new EtsyConnector({ gateway }).capabilities).toEqual({
      searchProducts: true,
      getProductDetail: true,
      getSellerDetail: true,
      getReviews: true,
      getSearchMetrics: false,
      getSalesMetrics: false,
    });
    expect(new TemuConnector({ gateway }).capabilities).toEqual({
      searchProducts: true,
      getProductDetail: true,
      getSellerDetail: false,
      getReviews: true,
      getSearchMetrics: false,
      getSalesMetrics: false,
    });
  });
});

describe('EtsyConnector', () => {
  it('delegates search to the collection gateway with an encoded Etsy URL', async () => {
    const { gateway, calls } = gatewayReturning(collectPayload({ records: [listing()] }));

    const result = await new EtsyConnector({ gateway }).searchProducts({
      query: 'wall art',
      limit: 5,
      cursor: 'checkpoint-1',
    });

    expect(calls).toEqual([
      {
        platform: 'etsy',
        action: 'search',
        url: ETSY_SEARCH_URL,
        query: 'wall art',
        maxItems: 5,
        checkpoint: 'checkpoint-1',
      },
    ]);
    expect(result.status).toBe('success');
    expect(result.data).toEqual([listing()]);
    expect(result.source).toMatchObject({
      connectorId: 'etsy',
      sourceType: 'marketplace',
      sourceUrl: ETSY_SEARCH_URL,
      retrievedAt: NOW,
    });
  });

  it('encodes reserved characters in the search query', async () => {
    const { gateway, calls } = gatewayReturning(collectPayload());

    await new EtsyConnector({ gateway }).searchProducts({ query: 'wall art & décor' });

    expect(calls[0]?.url).toBe('https://www.etsy.com/search?q=wall%20art%20%26%20d%C3%A9cor');
  });

  it('reports partial when the gateway returns warnings', async () => {
    const { gateway } = gatewayReturning(
      collectPayload({ records: [listing()], warnings: ['search result 1: price missing'] }),
    );

    const result = await new EtsyConnector({ gateway }).searchProducts({ query: 'wall art' });

    expect(result.status).toBe('partial');
    expect(result.metadata?.warnings).toEqual(['search result 1: price missing']);
  });

  it('fails instead of dropping records that do not match the normalized listing schema', async () => {
    const { gateway } = gatewayReturning(
      collectPayload({ records: [{ platform: 'etsy', externalId: 'broken' }] }),
    );

    const result = await new EtsyConnector({ gateway }).searchProducts({ query: 'wall art' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error?.code).toBe('INVALID_RESPONSE');
  });

  it('returns unavailable when no collection gateway is configured', async () => {
    const result = await new EtsyConnector().searchProducts({ query: 'wall art' });

    expect(result.status).toBe('unavailable');
    expect(result.error?.code).toBe('CONNECTOR_UNAVAILABLE');
  });

  it('rejects an empty query without calling the gateway', async () => {
    const { gateway, calls } = gatewayReturning(collectPayload());

    const result = await new EtsyConnector({ gateway }).searchProducts({ query: '   ' });

    expect(result.status).toBe('failed');
    expect(result.error?.code).toBe('INVALID_INPUT');
    expect(calls).toHaveLength(0);
  });

  it('delegates product detail and parses the listing detail record', async () => {
    const detail = listingDetail();
    const { gateway, calls } = gatewayReturning(
      collectPayload({ records: [detail], pageUrl: detail.url }),
    );

    const result = await new EtsyConnector({ gateway }).getProductDetail({
      externalId: 'listing-1',
    });

    expect(calls[0]).toEqual({
      platform: 'etsy',
      action: 'listing_detail',
      url: 'https://www.etsy.com/listing/listing-1',
    });
    expect(result.status).toBe('success');
    expect(result.data).toEqual(detail);
  });

  it('delegates seller detail for Etsy', async () => {
    const seller = sellerDetail();
    const { gateway, calls } = gatewayReturning(
      collectPayload({ records: [seller], pageUrl: seller.shopUrl }),
    );

    const result = await new EtsyConnector({ gateway }).getSellerDetail({
      externalId: 'shop-1',
    });

    expect(calls[0]).toEqual({
      platform: 'etsy',
      action: 'seller_detail',
      url: 'https://www.etsy.com/shop/shop-1',
    });
    expect(result.status).toBe('success');
    expect(result.data?.externalId).toBe('shop-1');
  });

  it('delegates reviews and parses normalized reviews', async () => {
    const { gateway, calls } = gatewayReturning(
      collectPayload({
        records: [review()],
        pageUrl: 'https://www.etsy.com/listing/listing-1/reviews',
      }),
    );

    const result = await new EtsyConnector({ gateway }).getReviews({
      listingExternalId: 'listing-1',
    });

    expect(calls[0]).toEqual({
      platform: 'etsy',
      action: 'reviews',
      url: 'https://www.etsy.com/listing/listing-1/reviews',
    });
    expect(result.status).toBe('success');
    expect(result.data).toEqual([review()]);
  });

  it('fails when a detail request yields no record', async () => {
    const { gateway } = gatewayReturning(collectPayload());

    const result = await new EtsyConnector({ gateway }).getProductDetail({
      externalId: 'listing-1',
    });

    expect(result.status).toBe('failed');
    expect(result.error?.code).toBe('EMPTY_RESULT');
  });
});

describe('TemuConnector', () => {
  it('delegates search to the collection gateway with an encoded Temu URL', async () => {
    const { gateway, calls } = gatewayReturning(
      collectPayload({ platform: 'temu', pageUrl: TEMU_SEARCH_URL, records: [listing()] }),
    );

    const result = await new TemuConnector({ gateway }).searchProducts({ query: 'wall art' });

    expect(calls[0]).toEqual({
      platform: 'temu',
      action: 'search',
      url: TEMU_SEARCH_URL,
      query: 'wall art',
    });
    expect(result.status).toBe('success');
  });

  it('returns unsupported for seller detail instead of calling the gateway', async () => {
    const { gateway, calls } = gatewayReturning(collectPayload({ platform: 'temu' }));

    const result = await new TemuConnector({ gateway }).getSellerDetail?.({
      externalId: 'shop-1',
    });

    expect(result?.status).toBe('unsupported');
    expect(result?.error?.code).toBe('CONNECTOR_UNSUPPORTED');
    expect(calls).toHaveLength(0);
  });
});

describe('collection gateway failure mapping', () => {
  it('maps a rate-limit failure to rate_limited', async () => {
    const connector = new EtsyConnector({
      gateway: failingGateway(
        new CollectionGatewayError('RATE_LIMITED', 'Slow down', {
          retryable: true,
          status: 'rate_limited',
        }),
      ),
    });

    const result = await connector.searchProducts({ query: 'wall art' });

    expect(result.status).toBe('rate_limited');
    expect(result.error?.retryable).toBe(true);
  });

  it('maps a disconnected browser to unavailable', async () => {
    const connector = new EtsyConnector({
      gateway: failingGateway(
        new CollectionGatewayError('BROWSER_DISCONNECTED', 'Native host disconnected', {
          retryable: true,
        }),
      ),
    });

    const result = await connector.searchProducts({ query: 'wall art' });

    expect(result.status).toBe('unavailable');
    expect(result.error?.retryable).toBe(true);
  });

  it('maps an unknown error to failed without inventing data', async () => {
    const connector = new EtsyConnector({
      gateway: failingGateway(new Error('selector exploded')),
    });

    const result = await connector.searchProducts({ query: 'wall art' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ message: 'selector exploded', retryable: false });
  });
});

describe('extension collection gateway adapter', () => {
  it('sends one collect task and returns the aggregated result payload', async () => {
    const sent: CollectionGatewayRequest[] = [];
    const gateway = createExtensionCollectionGateway({
      async sendTask(input) {
        sent.push(input);
        return {
          taskId: 'extension-task-1',
          platform: 'etsy',
          pageUrl: ETSY_SEARCH_URL,
          records: [listing()],
          extractedAt: NOW,
          warnings: ['one warning'],
        };
      },
    });

    const result = await gateway.collect({
      platform: 'etsy',
      action: 'search',
      url: ETSY_SEARCH_URL,
      query: 'wall art',
    });

    expect(sent).toEqual([
      { platform: 'etsy', action: 'search', url: ETSY_SEARCH_URL, query: 'wall art' },
    ]);
    expect(result).toEqual({
      taskId: 'extension-task-1',
      platform: 'etsy',
      pageUrl: ETSY_SEARCH_URL,
      records: [listing()],
      extractedAt: NOW,
      warnings: ['one warning'],
    });
  });
});

describe('marketplace connector registration', () => {
  it('registers Etsy and Temu in a shared registry', () => {
    const { gateway } = gatewayReturning(collectPayload());
    const registry = registerMarketplaceConnectors(new ConnectorRegistry(), gateway);

    expect(registry.listMarketplaces()).toEqual(['etsy', 'temu']);
    expect(registry.getMarketplace('etsy')?.id).toBe('etsy');
    expect(registry.getMarketplace('temu')?.id).toBe('temu');
    expect(registry.getMarketplace('temu')?.capabilities.getSellerDetail).toBe(false);
  });
});
