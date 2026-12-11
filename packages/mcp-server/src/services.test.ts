import { describe, expect, it } from 'vitest';

import { createFakeServices } from './testing.ts';

describe('McpServices', () => {
  it('exposes the research run and lifecycle ports', () => {
    const services = createFakeServices();
    expect(services.runs).toBeDefined();
    expect(services.runs.artifacts).toEqual([]);
    expect(typeof services.research.start).toBe('function');
    expect(typeof services.research.cancel).toBe('function');
  });

  it('records run mutations in the fake arrays', async () => {
    const services = createFakeServices();
    const note = services.runs.note('r1', 'finding', 'price gap above $30', ['ev-1']);
    expect(note.kind).toBe('finding');
    expect(services.runs.notes).toEqual([note]);

    await expect(services.runs.finalize('r1')).rejects.toMatchObject({
      code: 'CONTRACT_REFUSED',
    });
    const published = await services.runs.finalize('r1', { allowInconclusive: true });
    expect(published.status).toBe('inconclusive');
  });

  it('returns deterministic context with one listing and no gaps', () => {
    const services = createFakeServices();
    const context = services.runs.getContext('r1');
    expect(context.coverage).toMatchObject({ listings: 1, observationPoints: 2 });
    expect(context.gaps).toEqual([]);
  });
});
