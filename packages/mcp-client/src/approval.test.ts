import type { McpServerConfig } from '@product-intelligence/contracts';
import { describe, expect, it } from 'vitest';

import { classifyToolName, resolveToolPolicy, buildToolPolicies } from './approval.ts';

function server(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'ss',
    name: 'SellerSprite',
    enabled: true,
    transport: 'http',
    url: 'https://mcp.sellersprite.com/mcp',
    headers: {},
    secretHeaders: [],
    toolAllowlist: [],
    toolDenylist: [],
    toolPolicies: {},
    approvalMode: 'manual',
    maxExposedTools: 20,
    connectTimeoutMs: 5000,
    toolTimeoutMs: 30000,
    maxCallsPerRun: 20,
    requestsPerMinute: 40,
    ...overrides,
  };
}

describe('classifyToolName', () => {
  it('classifies vendor-neutral read verbs as read-only', () => {
    expect(classifyToolName('get_listing')).toBe('read-only');
    expect(classifyToolName('list_products')).toBe('read-only');
    expect(classifyToolName('keyword_search')).toBe('read-only');
    expect(classifyToolName('asin_detail')).toBe('read-only-candidate');
  });

  it('classifies mutating verbs first', () => {
    expect(classifyToolName('delete_account')).toBe('mutating');
    expect(classifyToolName('order_create')).toBe('mutating');
    expect(classifyToolName('export_csv')).toBe('mutating');
  });

  it('never classifies run/execute as read-only', () => {
    expect(classifyToolName('run_query')).toBe('unknown');
    expect(classifyToolName('execute_sql')).toBe('unknown');
  });

  it('puts vendor-specific names in the candidate bucket', () => {
    expect(classifyToolName('asin_prediction_sales')).toBe('read-only-candidate');
    expect(classifyToolName('keepa_trend')).toBe('read-only-candidate');
  });

  it('leaves unrecognised names unknown', () => {
    expect(classifyToolName('trademark_lookup')).toBe('unknown');
    expect(classifyToolName('frobnicate')).toBe('unknown');
  });
});

describe('resolveToolPolicy', () => {
  it('denies by default in manual mode', () => {
    expect(resolveToolPolicy(server(), 'get_listing')).toBe('approval');
  });

  it('auto-runs read-only candidates in read-only-auto mode', () => {
    expect(
      resolveToolPolicy(server({ approvalMode: 'read-only-auto' }), 'asin_detail'),
    ).toBe('auto');
  });

  it('still asks for unknown tools in read-only-auto mode', () => {
    expect(resolveToolPolicy(server({ approvalMode: 'read-only-auto' }), 'trademark_lookup')).toBe(
      'approval',
    );
  });

  it('auto-runs everything in auto mode', () => {
    expect(resolveToolPolicy(server({ approvalMode: 'auto' }), 'delete_account')).toBe('auto');
  });

  it('lets an explicit per-tool policy win', () => {
    expect(
      resolveToolPolicy(server({ toolPolicies: { delete_account: 'auto' } }), 'delete_account'),
    ).toBe('auto');
    expect(
      resolveToolPolicy(
        server({ approvalMode: 'auto', toolPolicies: { get_listing: 'approval' } }),
        'get_listing',
      ),
    ).toBe('approval');
  });
});

describe('buildToolPolicies', () => {
  it('returns one entry per tool with its resolved policy', () => {
    const result = buildToolPolicies(server({ approvalMode: 'read-only-auto' }), [
      'asin_detail',
      'trademark_lookup',
    ]);

    expect(result).toEqual([
      { originalName: 'asin_detail', policy: 'auto' },
      { originalName: 'trademark_lookup', policy: 'approval' },
    ]);
  });
});
