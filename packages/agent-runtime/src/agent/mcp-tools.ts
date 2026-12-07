import type { MCPClient } from '@ai-sdk/mcp';
import type { ToolSet } from 'ai';

/**
 * The subset of `MCPClient` this package needs to materialize tools.
 *
 * Defined structurally so callers can inject a fake in tests without opening a
 * transport. The desktop composition root creates the real client with
 * `createMCPClient` and injects it here; this package stays transport-agnostic
 * and never opens a connection or a socket.
 */
export interface McpClientLike {
  tools(): Promise<ToolSet>;
  /**
   * Present on the real client. The composition root owns the client
   * lifecycle, so this helper never calls `close`.
   */
  close?: () => Promise<void>;
}

type AssertTrue<T extends true> = T;

/**
 * Compile-time check that the installed `@ai-sdk/mcp` client is accepted by
 * `createMcpToolSet` without widening to `unknown`.
 */
export type McpClientIsCompatible = AssertTrue<MCPClient extends McpClientLike ? true : false>;

/**
 * Materializes the tool set exposed by an MCP client.
 *
 * Connection setup, auth, and teardown belong to the caller. Returning the
 * client's own record keeps tool identity (and therefore schemas/execute
 * functions) intact.
 */
export async function createMcpToolSet(client: McpClientLike): Promise<ToolSet> {
  return client.tools();
}
