import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createResearchAgent } from './research-agent.ts';

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

describe('createResearchAgent', () => {
  it('executes a tool and then stops', async () => {
    const calls: unknown[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: [
        {
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'search_marketplace_products',
              input: '{"query":"wall art"}',
            },
          ],
          finishReason: { unified: 'tool-calls', raw: undefined },
          usage,
          warnings: [],
        },
        {
          content: [{ type: 'text', text: 'Found candidates.' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage,
          warnings: [],
        },
      ],
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 4,
      tools: {
        search_marketplace_products: {
          description: 'search',
          inputSchema: z.object({ query: z.string() }),
          execute: async (input) => {
            calls.push(input);
            return { items: [] };
          },
        },
      },
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(calls).toEqual([{ query: 'wall art' }]);
    expect(result.text).toBe('Found candidates.');
    expect(result.steps.length).toBeGreaterThanOrEqual(2);
  });
});
