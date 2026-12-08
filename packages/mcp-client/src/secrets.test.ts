import { describe, expect, it } from 'vitest';

import { secretKeyFor, secretKeysFor } from './secrets.ts';

describe('secret key naming', () => {
  it('uses the documented mcp.<serverId>.<header> shape', () => {
    expect(secretKeyFor('sellersprite', 'secret-key')).toBe('mcp.sellersprite.secret-key');
  });

  it('lowercases and sanitizes the header segment', () => {
    expect(secretKeyFor('ss', 'X-Api-Key')).toBe('mcp.ss.x-api-key');
    expect(secretKeyFor('ss', 'weird header')).toBe('mcp.ss.weird_header');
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
