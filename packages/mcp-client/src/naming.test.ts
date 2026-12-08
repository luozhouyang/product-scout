import { describe, expect, it } from 'vitest';

import {
  MAX_TOOL_NAME_LENGTH,
  ToolNameRegistry,
  namespaceToolName,
  toServerSlug,
  wasToolNameTruncated,
} from './naming.ts';

const SLUG_PATTERN = /^[a-z0-9_-]{1,16}$/;

describe('toServerSlug', () => {
  it('lowercases and replaces illegal characters', () => {
    expect(toServerSlug('Seller Sprite')).toBe('seller_sprite');
    expect(toServerSlug('my.server')).toBe('my_server');
  });

  it('produces the documented SellerSprite slug', () => {
    expect(toServerSlug('sellersprite')).toBe('sellersprite');
  });

  it('never leaves a trailing underscore on a truncated slug', () => {
    expect(toServerSlug('sellersprite_us_prod')).not.toMatch(/_$/);
  });

  it('is idempotent', () => {
    for (const value of [
      'sellersprite_us_prod',
      'api_server_prod_us',
      'a'.repeat(40),
      'Seller Sprite',
    ]) {
      expect(toServerSlug(toServerSlug(value))).toBe(toServerSlug(value));
    }
  });

  it('keeps truncated slugs distinct instead of silently colliding', () => {
    expect(toServerSlug('brave-search-api')).not.toBe(toServerSlug('brave-search-api-2'));
    expect(toServerSlug('api_server_prod_us')).not.toBe(toServerSlug('api_server_prod_eu'));
  });

  it('keeps every produced slug within the slug grammar', () => {
    const inputs = [
      'sellersprite',
      'Seller Sprite',
      'my.server',
      '!!!',
      'sellersprite_us_prod',
      'api_server_prod_us',
      'api_server_prod_eu',
      'brave-search-api',
      'brave-search-api-2',
      'a'.repeat(40),
      '_'.repeat(20),
    ];

    for (const input of inputs) {
      expect(toServerSlug(input)).toMatch(SLUG_PATTERN);
    }
  });
});

describe('namespaceToolName', () => {
  it('produces the documented Claude-compatible name', () => {
    expect(namespaceToolName('sellersprite', 'asin_detail')).toBe('mcp__sellersprite__asin_detail');
  });

  it('sanitizes illegal characters in the tool segment', () => {
    expect(namespaceToolName('ss', 'asin.detail/v2')).toBe('mcp__ss__asin_detail_v2');
  });

  it('re-slugging the server does not change the namespaced name', () => {
    expect(namespaceToolName('sellersprite_us_prod', 'asin_detail')).toBe(
      namespaceToolName(toServerSlug('sellersprite_us_prod'), 'asin_detail'),
    );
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

  it('gives tools with an empty sanitized segment distinct names', () => {
    const empty = namespaceToolName('ss', '');
    const emoji = namespaceToolName('ss', '😀');

    expect(empty).not.toBe(emoji);
    expect(empty.length).toBeGreaterThan('mcp__ss__'.length);
    expect(emoji.length).toBeGreaterThan('mcp__ss__'.length);
  });
});

describe('wasToolNameTruncated', () => {
  it('is false for a short name', () => {
    expect(wasToolNameTruncated('ss', 'asin_detail')).toBe(false);
  });

  it('is false at exactly the length limit', () => {
    const prefix = 'mcp__ss__';
    const exactName = 'a'.repeat(MAX_TOOL_NAME_LENGTH - prefix.length);

    expect(wasToolNameTruncated('ss', exactName)).toBe(false);
    expect(namespaceToolName('ss', exactName)).toBe(`${prefix}${exactName}`);
    expect(namespaceToolName('ss', exactName)).toHaveLength(MAX_TOOL_NAME_LENGTH);
  });

  it('is true one character past the length limit and still fits the result', () => {
    const prefix = 'mcp__ss__';
    const overlongName = 'a'.repeat(MAX_TOOL_NAME_LENGTH - prefix.length + 1);

    expect(wasToolNameTruncated('ss', overlongName)).toBe(true);
    expect(namespaceToolName('ss', overlongName)).toHaveLength(MAX_TOOL_NAME_LENGTH);
  });

  it('agrees with the shape of namespaceToolName', () => {
    const prefix = 'mcp__ss__';
    const samples = ['asin_detail', 'a_b', 'x'.repeat(100), 'x'.repeat(200), 'a-b'];

    for (const sample of samples) {
      const result = namespaceToolName('ss', sample);
      if (wasToolNameTruncated('ss', sample)) {
        expect(result).toMatch(/_[a-z0-9]{6}$/);
        expect(result).toHaveLength(MAX_TOOL_NAME_LENGTH);
      } else {
        expect(result).toBe(`${prefix}${sample}`);
        expect(result.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
      }
    }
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
