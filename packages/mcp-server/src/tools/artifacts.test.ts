import { describe, expect, it } from 'vitest';

import { createToolRegistry } from './index.ts';
import { createFakeServices, testListing } from '../testing.ts';

describe('artifact persistence', () => {
  it('records an artifact when researchId is provided', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    await registry.call(
      'analyze_competition',
      { query: 'wall art', market: 'US', researchId: 'r1' },
      {},
    );
    expect(services.runs.artifacts).toHaveLength(1);
    expect(services.runs.artifacts[0]?.kind).toBe('competition');
  });

  it('skips artifacts for output without evidence', async () => {
    const services = createFakeServices({
      observations: {
        listByListing: () => [],
        latestForListing: () => undefined,
      },
    });
    const registry = createToolRegistry(services);
    await registry.call(
      'analyze_competition',
      { query: 'wall art', market: 'US', researchId: 'r1' },
      {},
    );
    expect(services.runs.artifacts).toHaveLength(0);
  });

  it('records the calling tool in scope and its warnings as unknowns', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    await registry.call(
      'analyze_competition',
      { query: 'wall art', market: 'US', researchId: 'r1' },
      {},
    );
    const artifact = services.runs.artifacts[0];
    expect(artifact?.scope).toMatchObject({ tool: 'analyze_competition' });
    expect(artifact?.unknowns).toContain(
      'review rows are not available; review volume uses declared observation counts when present',
    );
  });

  it('records artifacts from different read tools of the same kind separately', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    await registry.call('search_marketplace_products', { query: 'wall art', researchId: 'r1' }, {});
    await registry.call('get_listing_detail', { listingId: testListing.id, researchId: 'r1' }, {});
    expect(services.runs.artifacts).toHaveLength(2);
    expect(services.runs.artifacts.map((artifact) => artifact.scope['tool'])).toEqual([
      'search_marketplace_products',
      'get_listing_detail',
    ]);
    expect(services.runs.artifacts.every((artifact) => artifact.status === 'fresh')).toBe(true);
  });

  it('stays a pure read without researchId', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    await registry.call('analyze_competition', { query: 'wall art', market: 'US' }, {});
    expect(services.runs.artifacts).toHaveLength(0);
  });
});
