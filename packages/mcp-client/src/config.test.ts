import { describe, expect, it } from 'vitest';

import { normalizeServerEntry, parseImportDocument, toExportDocument } from './config.ts';

describe('normalizeServerEntry', () => {
  it('accepts streamableHttp and normalizes the transport', () => {
    const parsed = normalizeServerEntry('sellersprite', {
      type: 'streamableHttp',
      url: 'https://mcp.sellersprite.com/mcp',
      headers: {},
    });

    expect(parsed.config!.transport).toBe('http');
    expect(parsed.config!.approvalMode).toBe('manual');
    expect(parsed.warnings).toEqual([]);
  });

  it('accepts an sse server and a scheme-less url', () => {
    const parsed = normalizeServerEntry('ss', {
      type: 'sse',
      url: 'mcp.sellersprite.com/sse',
    });

    expect(parsed.config!.transport).toBe('sse');
    expect(parsed.config!.url).toBe('https://mcp.sellersprite.com/sse');
  });

  it('moves a quick-integration secret-key query param into secrets', () => {
    const parsed = normalizeServerEntry('ss', {
      type: 'http',
      url: 'https://mcp.sellersprite.com/mcp?secret-key=abc123',
    });

    expect(parsed.config!.url).toBe('https://mcp.sellersprite.com/mcp');
    expect(parsed.config!.secretHeaders).toContain('secret-key');
    expect(parsed.secrets).toEqual({ 'secret-key': 'abc123' });
  });

  it('moves sensitive headers into secrets and leaves them out of headers', () => {
    const parsed = normalizeServerEntry('ss', {
      type: 'http',
      url: 'https://mcp.sellersprite.com/mcp',
      headers: { 'secret-key': 'abc', 'x-trace': 'on' },
    });

    expect(parsed.secrets).toEqual({ 'secret-key': 'abc' });
    expect(parsed.config!.headers).toEqual({ 'x-trace': 'on' });
    expect(parsed.config!.secretHeaders).toEqual(['secret-key']);
  });

  it('reports an unresolved ${ENV_VAR} placeholder instead of storing it', () => {
    const parsed = normalizeServerEntry(
      'ss',
      {
        type: 'http',
        url: 'https://mcp.sellersprite.com/mcp',
        headers: { 'secret-key': '${SELLERSPRITE_KEY}' },
      },
      { env: {} },
    );

    expect(parsed.secrets).toEqual({});
    expect(parsed.needsSecret).toEqual([{ serverId: 'ss', header: 'secret-key' }]);
  });

  it('resolves an ${ENV_VAR} placeholder when the env value exists', () => {
    const parsed = normalizeServerEntry(
      'ss',
      {
        type: 'http',
        url: 'https://mcp.sellersprite.com/mcp',
        headers: { 'secret-key': '${SELLERSPRITE_KEY}' },
      },
      { env: { SELLERSPRITE_KEY: 'from-env' } },
    );

    expect(parsed.secrets).toEqual({ 'secret-key': 'from-env' });
    expect(parsed.needsSecret).toEqual([]);
  });

  it('rejects a non-https endpoint with a warning instead of an exception', () => {
    const parsed = normalizeServerEntry('bad', {
      type: 'http',
      url: 'http://example.com/mcp',
    });

    expect(parsed.config).toBeUndefined();
    expect(parsed.warnings[0]).toContain('https');
  });

  it('rejects a stdio entry because local servers are out of scope', () => {
    const parsed = normalizeServerEntry('local', {
      command: 'npx',
      args: ['-y', 'some-server'],
    });

    expect(parsed.config).toBeUndefined();
    expect(parsed.warnings[0]).toContain('stdio');
  });

  it('reads product fields from x-productIntelligence', () => {
    const parsed = normalizeServerEntry('ss', {
      type: 'http',
      url: 'https://mcp.sellersprite.com/mcp',
      'x-productIntelligence': {
        name: 'SellerSprite',
        approvalMode: 'read-only-auto',
        maxExposedTools: 8,
      },
    });

    expect(parsed.config!.name).toBe('SellerSprite');
    expect(parsed.config!.approvalMode).toBe('read-only-auto');
    expect(parsed.config!.maxExposedTools).toBe(8);
  });
});

describe('parseImportDocument', () => {
  it('reads a standard mcpServers document and skips bad entries', () => {
    const result = parseImportDocument({
      mcpServers: {
        sellersprite: { type: 'http', url: 'https://mcp.sellersprite.com/mcp' },
        broken: { type: 'http', url: 'http://insecure.example.com/mcp' },
      },
    });

    expect(result.servers.map((server) => server.id)).toEqual(['sellersprite']);
    expect(result.skipped).toEqual([{ id: 'broken', reason: expect.stringContaining('https') }]);
  });

  it('rejects a document without an mcpServers object', () => {
    expect(() => parseImportDocument({})).toThrow('mcpServers');
  });

  it('accepts a raw string document', () => {
    const result = parseImportDocument(
      '{"mcpServers":{"ss":{"type":"http","url":"https://mcp.sellersprite.com/mcp"}}}',
    );
    expect(result.servers).toHaveLength(1);
  });
});

describe('toExportDocument', () => {
  it('never exports secret values or secret header names', () => {
    const doc = toExportDocument([
      {
        id: 'ss',
        name: 'SellerSprite',
        enabled: true,
        transport: 'http',
        url: 'https://mcp.sellersprite.com/mcp',
        headers: { 'x-trace': 'on' },
        secretHeaders: ['secret-key'],
        toolAllowlist: [],
        toolDenylist: [],
        toolPolicies: {},
        approvalMode: 'manual',
        maxExposedTools: 20,
        connectTimeoutMs: 5000,
        toolTimeoutMs: 30000,
        maxCallsPerRun: 20,
        requestsPerMinute: 40,
      },
    ]);

    expect(doc.mcpServers['ss']?.headers).toEqual({ 'x-trace': 'on' });
    expect(JSON.stringify(doc)).not.toContain('secret-key');
    expect(doc.mcpServers['ss']?.['x-productIntelligence']?.enabled).toBe(true);
  });
});
