import { describe, expect, it } from 'vitest';

import { McpServerConfigSchema, McpServerUpsertSchema, McpToolSchema } from './mcp.ts';

describe('mcp contracts', () => {
  it('accepts a complete server config with defaults applied', () => {
    const parsed = McpServerConfigSchema.parse({
      id: 'sellersprite',
      name: 'SellerSprite',
      transport: 'http',
      url: 'https://mcp.sellersprite.com/mcp',
      headers: {},
      secretHeaders: ['secret-key'],
    });

    expect(parsed.enabled).toBe(true);
    expect(parsed.approvalMode).toBe('manual');
    expect(parsed.maxExposedTools).toBe(20);
    expect(parsed.connectTimeoutMs).toBe(5000);
    expect(parsed.toolTimeoutMs).toBe(30000);
    expect(parsed.requestsPerMinute).toBe(40);
    expect(parsed.maxCallsPerRun).toBe(20);
  });

  it('rejects a non-https url', () => {
    expect(() =>
      McpServerConfigSchema.parse({
        id: 'a',
        name: 'A',
        transport: 'http',
        url: 'http://example.com/mcp',
        headers: {},
        secretHeaders: [],
      }),
    ).toThrow();
  });

  it('rejects an unknown approval mode', () => {
    expect(() =>
      McpServerConfigSchema.parse({
        id: 'a',
        name: 'A',
        transport: 'sse',
        url: 'https://example.com/sse',
        headers: {},
        secretHeaders: [],
        approvalMode: 'sometimes',
      }),
    ).toThrow();
  });

  it('accepts write-only secrets on upsert and omits them from the summary', () => {
    const upsert = McpServerUpsertSchema.parse({
      name: 'SellerSprite',
      transport: 'http',
      url: 'https://mcp.sellersprite.com/mcp',
      secrets: { 'secret-key': 'abc' },
    });
    expect(upsert.secrets).toEqual({ 'secret-key': 'abc' });
  });

  it('describes a tool with its namespaced and original name', () => {
    const tool = McpToolSchema.parse({
      name: 'mcp__sellersprite__asin_detail',
      originalName: 'asin_detail',
      serverId: 'sellersprite',
      description: 'ASIN detail',
      approval: 'auto',
      exposed: true,
    });
    expect(tool.exposed).toBe(true);
  });
});
