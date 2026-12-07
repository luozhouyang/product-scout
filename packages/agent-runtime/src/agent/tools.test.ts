import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DEFAULT_TOOL_TIMEOUT_MS } from '../executor/task-executor.ts';
import type { ToolCallContext, ToolDefinition, ToolProvider } from '../executor/task-executor.ts';
import { createAgentTools } from './tools.ts';

interface RecordedCall {
  tool: string;
  input: unknown;
  context: ToolCallContext | undefined;
}

function createProvider(
  definitions: Map<string, ToolDefinition>,
  calls: RecordedCall[],
): ToolProvider {
  return {
    names: [...definitions.keys(), 'legacy'],
    definitions,
    async call(tool, input, context) {
      calls.push({ tool, input, context });
      return { tool };
    },
  };
}

describe('createAgentTools', () => {
  it('forwards description, schema, timeout and step id from definitions', async () => {
    const calls: RecordedCall[] = [];
    const definitions = new Map<string, ToolDefinition>([
      [
        'search',
        {
          name: 'search',
          description: 'Search things',
          inputSchema: z.object({ query: z.string() }),
          timeoutMs: 1234,
        },
      ],
    ]);
    const tools = createAgentTools(createProvider(definitions, calls));

    expect(Object.keys(tools)).toEqual(['search', 'legacy']);
    expect(tools.search?.description).toBe('Search things');
    expect(tools.legacy?.description).toBe('legacy');

    const searchSchema = tools.search?.inputSchema as z.ZodType | undefined;
    expect(searchSchema?.parse({ query: 'wall art' })).toEqual({ query: 'wall art' });
    const legacySchema = tools.legacy?.inputSchema as z.ZodType | undefined;
    expect(legacySchema?.parse({ anything: true })).toEqual({ anything: true });

    const controller = new AbortController();
    const execute = tools.search?.execute;
    if (execute === undefined) throw new Error('search tool has no execute');
    await execute(
      { query: 'wall art' },
      {
        toolCallId: 'c1',
        messages: [],
        abortSignal: controller.signal,
        context: undefined,
      },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ tool: 'search', input: { query: 'wall art' } });
    expect(calls[0]?.context).toMatchObject({
      signal: controller.signal,
      timeoutMs: 1234,
      stepId: 'search',
    });
  });

  it('falls back to the default timeout and omits the signal when absent', async () => {
    const calls: RecordedCall[] = [];
    const tools = createAgentTools(createProvider(new Map(), calls));

    const execute = tools.legacy?.execute;
    if (execute === undefined) throw new Error('legacy tool has no execute');
    await execute({ anything: true }, { toolCallId: 'c1', messages: [], context: undefined });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.context?.timeoutMs).toBe(DEFAULT_TOOL_TIMEOUT_MS);
    expect(calls[0]?.context?.stepId).toBe('legacy');
    expect(calls[0]?.context?.signal).toBeUndefined();
  });
});
