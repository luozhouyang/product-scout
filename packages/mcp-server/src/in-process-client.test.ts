import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createInProcessClient } from './in-process-client.ts';
import { createFakeServices } from './testing.ts';

interface ExecutableTool {
  execute(input: unknown, options: { toolCallId?: string }): Promise<unknown>;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value) ?? '')
    .digest('hex');
}

async function taskTools() {
  const services = createFakeServices();
  const client = await createInProcessClient(services);
  const tools = (await client.tools()) as unknown as Record<string, ExecutableTool>;
  return { services, tools };
}

describe('in-process research events', () => {
  it('records one event per read with a hashed input and evidence ids', async () => {
    const { services, tools } = await taskTools();
    const input = { researchId: 'r1' };

    await tools['get_research_context']?.execute(input, {});
    await tools['check_research']?.execute(input, {});

    expect(services.runs.events).toHaveLength(2);
    expect(services.runs.events).toEqual([
      expect.objectContaining({
        researchId: 'r1',
        tool: 'get_research_context',
        inputHash: sha256(input),
        outcome: 'ok',
        evidenceIds: [],
      }),
      expect.objectContaining({
        researchId: 'r1',
        tool: 'check_research',
        inputHash: sha256(input),
        outcome: 'ok',
        evidenceIds: [],
      }),
    ]);
    for (const event of services.runs.events) {
      expect(event.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('carries the evidence ids returned by the tool', async () => {
    const { services, tools } = await taskTools();

    await tools['note_finding']?.execute(
      { researchId: 'r1', kind: 'finding', content: 'price gap', evidenceIds: ['ev-9'] },
      {},
    );

    expect(services.runs.events).toHaveLength(1);
    expect(services.runs.events[0]).toMatchObject({
      researchId: 'r1',
      tool: 'note_finding',
      outcome: 'ok',
      evidenceIds: ['ev-9'],
    });
  });

  it('records a refusal when the result status is unsupported', async () => {
    const { services, tools } = await taskTools();

    const result = (await tools['finalize_research']?.execute({ researchId: 'r1' }, {})) as {
      status: string;
    };

    expect(result.status).toBe('unsupported');
    expect(services.runs.events).toHaveLength(1);
    expect(services.runs.events[0]).toMatchObject({
      researchId: 'r1',
      tool: 'finalize_research',
      outcome: 'refused',
    });
  });

  it('records an error event and re-throws the original failure', async () => {
    const { services, tools } = await taskTools();

    await expect(
      tools['note_finding']?.execute({ researchId: 'r1', kind: 'invalid', content: 'x' }, {}),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    expect(services.runs.events).toHaveLength(1);
    expect(services.runs.events[0]).toMatchObject({
      researchId: 'r1',
      tool: 'note_finding',
      outcome: 'error',
    });
  });

  it('starts recording from the result when the tool creates the run', async () => {
    const { services, tools } = await taskTools();

    await tools['start_research']?.execute(
      { goal: 'wall art', platforms: ['etsy'], markets: ['US'] },
      {},
    );

    expect(services.runs.events).toHaveLength(1);
    expect(services.runs.events[0]).toMatchObject({
      researchId: 'r1',
      tool: 'start_research',
      outcome: 'ok',
    });
  });

  it('does not record calls that have no research id', async () => {
    const { services, tools } = await taskTools();

    await tools['search_marketplace_products']?.execute({ query: 'wall art' }, {});

    expect(services.runs.events).toEqual([]);
  });

  it('exposes only the filtered definitions for the core budget', async () => {
    const services = createFakeServices();
    const client = await createInProcessClient(services, { toolset: 'core' });

    expect(client.definitions).toHaveLength(15);
    expect(Object.keys(await client.tools())).toHaveLength(15);
  });
});
