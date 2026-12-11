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
    expect(services.opportunities.scores.length).toBeGreaterThan(0);
    expect(services.opportunities.scores.every((score) => score.dimension === 'demand')).toBe(true);
    expect(services.opportunities.evidenceLinks.every((link) => link.dimension === 'demand')).toBe(
      true,
    );
    // Niche confidence is 0–1; persisted scores are 0–100.
    expect(
      services.opportunities.written.every(
        (opportunity) =>
          opportunity.score !== undefined &&
          opportunity.score > 0 &&
          opportunity.score <= 100 &&
          Number.isInteger(opportunity.score),
      ),
    ).toBe(true);
    expect(
      services.opportunities.scores.every((score) => score.score > 0 && score.score <= 100),
    ).toBe(true);
  });
});
