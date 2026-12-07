import type { CollectResultPayload } from '@product-intelligence/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../../tests/fixtures/database/seed.ts';
import { createCoreContainer, type CoreContainer } from './container.ts';

const NOW = '2026-12-07T00:00:00.000Z';

function searchPayload(): CollectResultPayload {
  return {
    taskId: 'task-1',
    platform: 'etsy',
    pageUrl: 'https://www.etsy.com/search?q=wall%20art',
    records: [
      {
        platform: 'etsy',
        externalId: 'listing-1',
        title: 'Handmade ceramic mug',
        url: 'https://www.etsy.com/listing/1/handmade-ceramic-mug',
        images: [],
        attributes: {},
        source: {
          sourceUrl: 'https://www.etsy.com/search?q=wall%20art',
          collectedAt: NOW,
          extractionMethod: 'dom-selector',
        },
      },
    ],
    extractedAt: NOW,
    warnings: [],
  };
}

let container: CoreContainer | undefined;

afterEach(() => {
  container?.close();
  container = undefined;
});

describe('createCoreContainer marketplace registration', () => {
  it('registers Etsy and Temu in the shared connector registry', () => {
    const database = createTestDatabase();
    container = createCoreContainer({ database });

    try {
      expect(container.connectors.listMarketplaces()).toEqual(['etsy', 'temu']);
      expect(container.connectors.getMarketplace('etsy')?.capabilities).toMatchObject({
        searchProducts: true,
        getSellerDetail: true,
        getSalesMetrics: false,
      });
      expect(container.connectors.getMarketplace('temu')?.capabilities).toMatchObject({
        getSellerDetail: false,
        getSalesMetrics: false,
      });
    } finally {
      container.close();
      container = undefined;
      database.close();
    }
  });

  it('wires the injected collection gateway into the registered connectors', async () => {
    const database = createTestDatabase();
    const calls: string[] = [];
    container = createCoreContainer({
      database,
      marketplaceGateway: {
        async collect(input) {
          calls.push(`${input.platform}:${input.action}`);
          return searchPayload();
        },
      },
    });

    try {
      const etsy = container.connectors.getMarketplace('etsy');
      const result = await etsy?.searchProducts({ query: 'wall art' });

      expect(calls).toEqual(['etsy:search']);
      expect(result?.status).toBe('success');
      expect(result?.data?.[0]?.externalId).toBe('listing-1');
    } finally {
      container.close();
      container = undefined;
      database.close();
    }
  });

  it('forwards the injected clock to marketplace connectors', async () => {
    const database = createTestDatabase();
    container = createCoreContainer({ database, now: () => new Date(NOW) });

    try {
      const etsy = container.connectors.getMarketplace('etsy');
      const result = await etsy?.searchProducts({ query: 'wall art' });

      expect(result?.status).toBe('unavailable');
      expect(result?.source.retrievedAt).toBe(NOW);
    } finally {
      container.close();
      container = undefined;
      database.close();
    }
  });
});
