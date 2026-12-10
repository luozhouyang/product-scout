import { describe, expect, it } from 'vitest';

import { createToolRegistry } from './index.ts';
import { createFakeServices, testListing } from '../testing.ts';

describe('opportunity persistence', () => {
  it('writes opportunities when researchId is present', async () => {
    const services = createFakeServices({
      listings: {
        findById: (id) => (id === testListing.id ? testListing : undefined),
        search: () => [
          testListing,
          { ...testListing, id: 'l2', externalId: 'e2', title: 'Botanical Wall Art Print Poster' },
        ],
      },
    });
    const registry = createToolRegistry(services);
    await registry.call(
      'discover_emerging_niches',
      { query: 'wall art', market: 'US', researchId: 'r1' },
      {},
    );
    expect(services.opportunities.written.length).toBeGreaterThan(0);
  });
});
