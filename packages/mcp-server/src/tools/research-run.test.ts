import { describe, expect, it } from 'vitest';

import { createFakeServices } from '../testing.ts';
import { createToolRegistry } from './index.ts';

describe('research run tools', () => {
  it('starts a research and returns both ids', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    const result = (await registry.call(
      'start_research',
      { goal: 'wall art', platforms: ['etsy'], markets: ['US'] },
      { confirmed: true },
    )) as { status: string; researchId: string; taskId: string };
    expect(result.status).toBe('ok');
    expect(result.researchId).toBe('r1');
    expect(result.taskId).toBe('t1');
  });

  it('returns context gaps as structured affordances', async () => {
    const registry = createToolRegistry(createFakeServices());
    const result = (await registry.call('get_research_context', { researchId: 'r1' }, {})) as {
      status: string;
      gaps: Array<{ next?: { tool: string } }>;
      coverage: { listings: number };
    };
    expect(result.status).toBe('ok');
    expect(result.coverage.listings).toBe(1);
  });

  it('appends a note without requiring destructive approval', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    await registry.call(
      'note_finding',
      {
        researchId: 'r1',
        kind: 'hypothesis',
        content: 'price gap above $30',
      },
      { confirmed: true },
    );
    expect(services.runs.notes).toHaveLength(1);
  });

  it('refuses publish when the contract fails', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    const result = (await registry.call('finalize_research', { researchId: 'r1' }, {})) as {
      status: string;
      warnings: string[];
    };
    expect(result.status).toBe('unsupported');
    expect(result.warnings.join(' ')).toContain('CONTRACT_REFUSED');
  });

  it('inventories 33 tools', () => {
    const registry = createToolRegistry(createFakeServices());
    expect(registry.names).toHaveLength(33);
    expect(new Set(registry.names).size).toBe(33);
  });
});
