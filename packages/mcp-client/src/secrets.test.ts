import { describe, expect, it } from 'vitest';

import { secretKeyFor, secretKeysFor } from './secrets.ts';

const KEY_PATTERN = /^mcp\.[^\s]+\.[a-z0-9_-]+$/;

describe('secret key naming', () => {
  it('uses the documented mcp.<serverId>.<header> shape', () => {
    expect(secretKeyFor('sellersprite', 'secret-key')).toBe('mcp.sellersprite.secret-key');
  });

  it('lowercases and sanitizes the header segment', () => {
    expect(secretKeyFor('ss', 'X-Api-Key')).toBe('mcp.ss.x-api-key');
  });

  it('hashes headers whose sanitized form differs from the lowercased original', () => {
    expect(secretKeyFor('ss', 'weird header')).toMatch(/^mcp\.ss\.weird_header_[a-z0-9]{4}$/);
  });

  it('keeps the documented key for plain headers', () => {
    expect(secretKeyFor('ss', 'secret-key')).toBe('mcp.ss.secret-key');
    expect(secretKeyFor('ss', 'X-Api-Key')).toBe('mcp.ss.x-api-key');
  });

  it('does not alias headers that differ only by an illegal character', () => {
    expect(secretKeyFor('ss', 'X.Foo')).not.toBe(secretKeyFor('ss', 'X_Foo'));
  });

  it('always produces a key matching the secret key grammar', () => {
    const headers = ['secret-key', 'X-Api-Key', 'X.Foo', 'X_Foo', 'weird header', 'a:b'];

    for (const header of headers) {
      expect(secretKeyFor('ss', header)).toMatch(KEY_PATTERN);
    }
  });

  it('rejects an empty server id', () => {
    expect(() => secretKeyFor('', 'secret-key')).toThrow('server id');
  });

  it('lists one key per secret header', () => {
    expect(
      secretKeysFor({
        id: 'ss',
        secretHeaders: ['secret-key', 'token'],
      }),
    ).toEqual(['mcp.ss.secret-key', 'mcp.ss.token']);
  });
});
