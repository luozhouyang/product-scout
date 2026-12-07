import { tool } from 'ai';
import type { ToolSet } from 'ai';

import type { McpServices } from './services.ts';
import type { McpToolDefinition, ToolExecutionContext } from './tool-registry.ts';
import { createToolRegistry } from './tools/index.ts';

export interface InProcessMcpClient {
  /** Materializes the one and only AI SDK tool set. */
  tools(): Promise<ToolSet>;
  definitions: McpToolDefinition[];
  close(): Promise<void>;
}

function toToolSet(registry: ReturnType<typeof createToolRegistry>): ToolSet {
  const entries = registry.definitions.map((definition) => {
    const execute = async (
      input: unknown,
      options: { abortSignal?: AbortSignal; toolCallId?: string },
    ): Promise<unknown> => {
      const context: ToolExecutionContext = {
        // The AI SDK approval policy derived from these same definitions is
        // the user-facing gate for mutating tools. Reaching `execute` means the
        // call was approved, so the registry may treat it as confirmed.
        ...(definition.mutates ? { confirmed: true } : {}),
        ...(options.abortSignal === undefined ? {} : { signal: options.abortSignal }),
        ...(options.toolCallId === undefined ? {} : { toolCallId: options.toolCallId }),
        ...(definition.timeoutMs === undefined ? {} : { timeoutMs: definition.timeoutMs }),
      };
      return registry.call(definition.name, input, context);
    };

    return [
      definition.name,
      tool({
        description: definition.description,
        inputSchema: definition.input,
        execute,
      }),
    ] as const;
  });

  return Object.fromEntries(entries) as ToolSet;
}

/**
 * In-process MCP client used by the desktop composition root.
 *
 * It does not open a socket or a child process: the same `ToolRegistry` that
 * backs the stdio server is adapted directly into an AI SDK `ToolSet`. The
 * returned `definitions` array is the source for the tool-approval policy, so
 * the runtime never keeps a second, drifting definition set.
 */
export async function createInProcessClient(services: McpServices): Promise<InProcessMcpClient> {
  const registry = createToolRegistry(services);
  const toolSet = toToolSet(registry);
  return {
    definitions: registry.definitions,
    tools: async () => toolSet,
    close: async () => undefined,
  };
}
