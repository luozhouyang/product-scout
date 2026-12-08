import { describe, expect, it } from 'vitest';

import {
  MAX_TOOL_NAME_LENGTH,
  ToolNameRegistry,
  namespaceToolName,
  toServerSlug,
} from './naming.ts';

describe('toServerSlug', () => {
  it('lowercases and replaces illegal characters', () => {
    expect(toServerSlug('Seller Sprite')).toBe('seller_sprite');
    expect(toServerSlug('my.server')).toBe('my_server');
  });

  it('produces the documented SellerSprite slug', () => {
    expect(toServerSlug('sellersprite')).toBe('sellersprite');
  });
});

describe('namespaceToolName', () => {
  it('produces the documented Claude-compatible name', () => {
    expect(namespaceToolName('sellersprite', 'asin_detail')).toBe('mcp__sellersprite__asin_detail');
  });

  it('sanitizes illegal characters in the tool segment', () => {
    expect(namespaceToolName('ss', 'asin.detail/v2')).toBe('mcp__ss__asin_detail_v2');
  });

  it('truncates long names and adds a stable hash, staying within 128 chars', () => {
    const longName = 'a'.repeat(200);
    const first = namespaceToolName('ss', longName);
    const second = namespaceToolName('ss', longName);

    expect(first.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
    expect(first).toBe(second);
    expect(first).not.toBe(namespaceToolName('ss', `${longName}b`));
  });

  it('keeps distinct long names distinct', () => {
    const first = namespaceToolName('ss', `${'x'.repeat(150)}1`);
    const second = namespaceToolName('ss', `${'x'.repeat(150)}2`);
    expect(first).not.toBe(second);
  });
});

describe('ToolNameRegistry', () => {
  it('deduplicates identical names and reports the loser', () => {
    const registry = new ToolNameRegistry();

    const first = registry.register('ss', 'asin_detail');
    const second = registry.register('ss', 'asin_detail');

    expect(first).toBe('mcp__ss__asin_detail');
    expect(second).toBeUndefined();
    expect(registry.duplicates).toEqual([{ serverId: 'ss', toolName: 'asin_detail' }]);
  });

  it('records the reverse mapping for persistence and diagnostics', () => {
    const registry = new ToolNameRegistry();
    registry.register('ss', 'asin_detail');

    expect(registry.mapping.get('mcp__ss__asin_detail')).toEqual({
      serverId: 'ss',
      originalName: 'asin_detail',
    });
  });
});
