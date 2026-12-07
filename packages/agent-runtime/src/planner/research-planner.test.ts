import { describe, expect, it, vi } from 'vitest';

import { ResearchPlanner } from './research-planner.ts';

function jsonProvider(payload: unknown) {
  return {
    generate: vi.fn().mockResolvedValue({
      text: JSON.stringify(payload),
      model: 'test-model',
      usage: { inputTokens: 10, outputTokens: 20 },
    }),
  };
}

describe('ResearchPlanner', () => {
  it('rejects a plan with unknown tools', async () => {
    const provider = {
      generate: vi.fn().mockResolvedValue({
        steps: [{ tool: 'drop_database', input: {} }],
      }),
    };
    const planner = new ResearchPlanner({
      provider,
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('find niches', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('normalizes a fenced JSON plan from the model', async () => {
    const provider = {
      generate: vi.fn().mockResolvedValue({
        text: [
          '```json',
          JSON.stringify({
            steps: [
              { id: 'collect', tool: 'search_marketplace_products', input: { query: 'botanical' } },
              { name: 'Inspect detail', tool: 'get_listing_detail', dependsOn: ['collect'] },
            ],
          }),
          '```',
        ].join('\n'),
        model: 'test-model',
        usage: { inputTokens: 10, outputTokens: 20 },
      }),
    };
    const planner = new ResearchPlanner({
      provider,
      allowedTools: ['search_marketplace_products', 'get_listing_detail'],
    });

    const plan = await planner.createPlan('find niches', { platform: 'etsy' });

    expect(plan.goal).toBe('find niches');
    expect(plan.id).toEqual(expect.any(String));
    expect(plan.createdAt).toEqual(expect.any(String));
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0]).toMatchObject({
      id: 'collect',
      name: 'search_marketplace_products',
      tool: 'search_marketplace_products',
      input: { query: 'botanical' },
      dependsOn: [],
    });
    expect(plan.steps[1]).toMatchObject({
      id: 'step-2',
      name: 'Inspect detail',
      tool: 'get_listing_detail',
      input: {},
      dependsOn: ['collect'],
    });
    expect(provider.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        responseFormat: 'json',
        system: expect.stringContaining('search_marketplace_products'),
      }),
    );
  });

  it('rejects a plan with more than twelve steps', async () => {
    const provider = jsonProvider({
      steps: Array.from({ length: 13 }, (_, index) => ({
        tool: 'search_marketplace_products',
        input: { index },
      })),
    });
    const planner = new ResearchPlanner({
      provider,
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('too much', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('rejects an empty plan', async () => {
    const planner = new ResearchPlanner({
      provider: jsonProvider({ steps: [] }),
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('nothing', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('rejects dependencies on unknown steps', async () => {
    const planner = new ResearchPlanner({
      provider: jsonProvider({
        steps: [{ tool: 'search_marketplace_products', dependsOn: ['missing'] }],
      }),
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('broken deps', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('rejects duplicate step ids', async () => {
    const planner = new ResearchPlanner({
      provider: jsonProvider({
        steps: [
          { id: 'same', tool: 'search_marketplace_products' },
          { id: 'same', tool: 'search_marketplace_products' },
        ],
      }),
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('duplicate ids', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('rejects dependency cycles', async () => {
    const planner = new ResearchPlanner({
      provider: jsonProvider({
        steps: [
          { id: 'a', tool: 'search_marketplace_products', dependsOn: ['b'] },
          { id: 'b', tool: 'search_marketplace_products', dependsOn: ['a'] },
        ],
      }),
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('cycle', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('rejects non-JSON model output', async () => {
    const planner = new ResearchPlanner({
      provider: { generate: vi.fn().mockResolvedValue({ text: 'I will research this for you.' }) },
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('prose', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('wraps provider failures as model errors', async () => {
    const planner = new ResearchPlanner({
      provider: { generate: vi.fn().mockRejectedValue(new Error('network down')) },
      allowedTools: ['search_marketplace_products'],
    });

    await expect(planner.createPlan('failure', {})).rejects.toMatchObject({
      code: 'MODEL_ERROR',
    });
  });

  it('honors a lower configured step limit', async () => {
    const planner = new ResearchPlanner({
      provider: jsonProvider({
        steps: [{ tool: 'search_marketplace_products' }, { tool: 'search_marketplace_products' }],
      }),
      allowedTools: ['search_marketplace_products'],
      maxSteps: 1,
    });

    await expect(planner.createPlan('one only', {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });
});
