import { tool } from 'ai';
import type { ToolSet } from 'ai';
import { z } from 'zod';

import { DEFAULT_TOOL_TIMEOUT_MS } from '../executor/task-executor.ts';
import type { ToolDefinition, ToolProvider } from '../executor/task-executor.ts';

/**
 * Adapts the executor's `ToolProvider` port into an AI SDK `ToolSet` so the
 * same registry can drive both the plan executor and the native tool loop.
 *
 * Definitions supply the description, input schema and timeout; providers that
 * only expose `names` still work (the name doubles as the description and the
 * input is unvalidated `unknown`).
 */
export function createAgentTools(provider: ToolProvider): ToolSet {
  const definitions = provider.definitions ?? new Map<string, ToolDefinition>();
  const names = provider.names ?? [...definitions.keys()];
  const entries = names.map((name) => {
    const definition = definitions.get(name);
    return [
      name,
      tool({
        description: definition?.description ?? name,
        inputSchema: definition?.inputSchema ?? z.unknown(),
        execute: async (input, { abortSignal, toolCallId }) =>
          provider.call(name, input, {
            toolCallId,
            ...(abortSignal === undefined ? {} : { signal: abortSignal }),
            timeoutMs: definition?.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
            // The model drives calls, so there is no plan step id here. `stepId`
            // keeps its historic name/type for the port contract but now carries
            // the tool name that made the call.
            stepId: name,
          }),
      }),
    ] as const;
  });
  return Object.fromEntries(entries);
}
