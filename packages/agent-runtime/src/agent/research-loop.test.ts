import { tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createResearchAgent } from './research-agent.ts';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function modelWith(calls: string[]) {
  return new MockLanguageModelV4({
    doGenerate: calls.map((call) => ({
      content: call.startsWith('finalize')
        ? [
            {
              type: 'tool-call' as const,
              toolCallId: 'c',
              toolName: 'finalize_research',
              input: '{}',
            },
          ]
        : [
            {
              type: 'tool-call' as const,
              toolCallId: 'a',
              toolName: 'analyze_competition',
              input: '{"query":"wall art","market":"US"}',
            },
          ],
      finishReason: { unified: 'tool-calls' as const, raw: undefined },
      usage,
      warnings: [],
    })),
  });
}

describe('research loop stop condition', () => {
  it('keeps running after a refused publish and stops after success', async () => {
    const seen: string[] = [];
    const agent = createResearchAgent({
      model: modelWith(['analyze', 'finalize-refused', 'finalize-ok']),
      instructions: 'test',
      tools: {
        analyze_competition: tool({
          description: 'analyze',
          inputSchema: z.object({ query: z.string(), market: z.string() }),
          execute: async () => {
            seen.push('analyze');
            return { status: 'ok' };
          },
        }),
        finalize_research: tool({
          description: 'publish',
          inputSchema: z.object({}),
          execute: async () => {
            const attempt = seen.filter((entry) => entry === 'finalize').length;
            seen.push('finalize');
            return attempt === 0
              ? { status: 'refused', findings: [{ code: 'stale_artifact' }] }
              : { status: 'published', reportId: 'rep1' };
          },
        }),
      },
    });
    await agent.generate({ prompt: 'research wall art' });
    expect(seen).toEqual(['analyze', 'finalize', 'finalize']);
  });

  it('stops on a publish reported inside an MCP-style result envelope', async () => {
    const seen: string[] = [];
    const agent = createResearchAgent({
      model: modelWith(['analyze', 'finalize-wrapped', 'finalize-extra']),
      instructions: 'test',
      tools: {
        analyze_competition: tool({
          description: 'analyze',
          inputSchema: z.object({ query: z.string(), market: z.string() }),
          execute: async () => {
            seen.push('analyze');
            return { status: 'ok' };
          },
        }),
        finalize_research: tool({
          description: 'publish',
          inputSchema: z.object({}),
          execute: async () => {
            seen.push('finalize');
            return {
              content: [{ type: 'text', text: '{"status":"published","reportId":"rep1"}' }],
            };
          },
        }),
      },
    });

    await agent.generate({ prompt: 'research wall art' });
    expect(seen).toEqual(['analyze', 'finalize']);
  });

  it('stops on a structuredContent publish status', async () => {
    const seen: string[] = [];
    const agent = createResearchAgent({
      model: modelWith(['finalize-structured', 'finalize-extra']),
      instructions: 'test',
      tools: {
        finalize_research: tool({
          description: 'publish',
          inputSchema: z.object({}),
          execute: async () => {
            seen.push('finalize');
            return { content: [], structuredContent: { status: 'inconclusive' } };
          },
        }),
      },
    });

    await agent.generate({ prompt: 'research wall art' });
    expect(seen).toEqual(['finalize']);
  });
});
