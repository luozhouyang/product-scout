import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { createMCPClient } from '@ai-sdk/mcp';
import { jsonSchema, tool as aiTool } from 'ai';
import type { ToolSet } from 'ai';
import { assertUrlIsSafeToFetch, createGuardedFetch } from 'guarded-fetch';

import type { McpClientHandle, McpListToolsResult, McpToolDefinition } from './connection.ts';

/** Narrows an SDK tool entry to the fields this package consumes. */
function toDefinition(tool: {
  name: string;
  description?: string | undefined;
  inputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean | undefined } | undefined;
}): McpToolDefinition {
  const definition: McpToolDefinition = { name: tool.name };
  if (tool.description !== undefined) definition.description = tool.description;
  if (tool.inputSchema !== undefined) definition.inputSchema = tool.inputSchema;
  if (tool.annotations?.readOnlyHint !== undefined) {
    definition.annotations = { readOnlyHint: tool.annotations.readOnlyHint };
  }
  return definition;
}

/**
 * Adapts an official MCP `Client` to the structural handle used everywhere else.
 *
 * Used by tests over `InMemoryTransport` and by any caller that already owns a
 * client. `tools()` converts the listed tools once and caches the set, so the
 * catalog merge does not re-list tools per exposed tool.
 */
export function createHandleFromMcpClient(client: Client): McpClientHandle {
  let cached: ToolSet | undefined;

  const listTools = async (): Promise<McpListToolsResult> => {
    const listed = await client.listTools();
    return { tools: listed.tools.map(toDefinition) };
  };

  return {
    listTools,
    tools: async () => {
      if (cached !== undefined) return cached;

      const listed = await listTools();
      const entries = listed.tools.map((definition) => {
        const inputSchema = definition.inputSchema ?? {
          type: 'object',
          properties: {},
          additionalProperties: false,
        };
        const execute = async (input: unknown): Promise<unknown> =>
          client.callTool({
            name: definition.name,
            arguments: (input ?? {}) as Record<string, unknown>,
          });

        return [
          definition.name,
          aiTool({
            description: definition.description ?? definition.name,
            inputSchema: jsonSchema(inputSchema as never),
            execute,
          }),
        ] as const;
      });

      cached = Object.fromEntries(entries) as ToolSet;
      return cached;
    },
    callTool: (args) =>
      client.callTool({
        name: args.name,
        arguments: args.arguments ?? {},
      }),
    close: () => client.close(),
  };
}

type GuardedFetch = ReturnType<typeof createGuardedFetch>;

let guardedFetch: GuardedFetch | undefined;

/** One process-wide guarded fetch, shared by every remote MCP client. */
function sharedGuardedFetch(): GuardedFetch {
  guardedFetch ??= createGuardedFetch();
  return guardedFetch;
}

/** Closes the process-wide guarded fetch and clears it. Call on app quit. */
export async function closeSharedGuardedFetch(): Promise<void> {
  const current = guardedFetch;
  guardedFetch = undefined;
  await current?.close();
}

/**
 * Pre-flight check for a user-configured endpoint, without a request.
 *
 * `McpServerConfigSchema` already enforces `https:` at parse time; this adds
 * the SSRF/DNS check at save time so a private-address endpoint is rejected
 * when the user adds it, not only when the first connect fails.
 *
 * @throws GuardedFetchError when the endpoint is unreachable or unsafe.
 */
export async function assertMcpUrlIsSafe(url: string): Promise<void> {
  await assertUrlIsSafeToFetch(url, { httpsOnly: true });
}

export interface AiSdkMcpClientInput {
  config: { id: string; transport: 'http' | 'sse'; url: string };
  headers: Record<string, string>;
}

/**
 * Creates a remote MCP client through the AI SDK.
 *
 * `redirect: 'error'` plus `guarded-fetch` gives SSRF, DNS-rebinding, header and
 * response-size protection for a URL the user typed. `maxRetries: 0` keeps a
 * paid API from being retried silently.
 */
export async function createAiSdkMcpClient(input: AiSdkMcpClientInput): Promise<McpClientHandle> {
  // Re-checked per connect (not only at save): a hand-edited config file must
  // not be able to point the transport at an unsafe host.
  await assertMcpUrlIsSafe(input.config.url);

  const client = await createMCPClient({
    transport: {
      type: input.config.transport,
      url: input.config.url,
      headers: input.headers,
      redirect: 'error',
      fetch: sharedGuardedFetch(),
    },
    maxRetries: 0,
    clientName: `product-intelligence:${input.config.id}`,
  });

  return {
    listTools: async () => {
      const listed = await client.listTools();
      return { tools: listed.tools.map(toDefinition) };
    },
    tools: () => client.tools(),
    callTool: (args) =>
      client.callTool({
        name: args.name,
        arguments: args.arguments ?? {},
      }),
    close: () => client.close(),
  };
}
