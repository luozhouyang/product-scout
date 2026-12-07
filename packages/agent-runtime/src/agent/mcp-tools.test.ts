import type { ToolSet } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import { createMcpToolSet } from './mcp-tools.ts';

describe('createMcpToolSet', () => {
  it('delegates to the client tool set and preserves its identity', async () => {
    const tools = {
      search: { description: 'Search the web' },
    } as unknown as ToolSet;
    const listTools = vi.fn(async () => tools);
    const close = vi.fn(async () => undefined);

    const result = await createMcpToolSet({ tools: listTools, close });

    expect(result).toBe(tools);
    expect(listTools).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });
});
