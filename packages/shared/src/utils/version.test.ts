import { describe, expect, it } from 'vitest';

import { compareSemverVersions, parseSemver } from './version.ts';

describe('parseSemver', () => {
  it('parses plain and v-prefixed versions', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseSemver('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseSemver(' 1.2.3-beta.2+build.5 ')).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: ['beta', '2'],
    });
  });

  it.each(['', 'abc', '1.2', '1.2.3.4', '1.2.x'])('rejects %s', (value) => {
    expect(parseSemver(value)).toBeUndefined();
  });
});

describe('compareSemverVersions', () => {
  it('orders numeric fields', () => {
    expect(compareSemverVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemverVersions('0.1.10', '0.1.9')).toBe(1);
    expect(compareSemverVersions('0.1.9', '0.1.10')).toBe(-1);
    expect(compareSemverVersions('1.0.0', '0.99.99')).toBe(1);
    expect(compareSemverVersions('v1.0.0', '1.0.0')).toBe(0);
  });

  it('treats a prerelease as lower than the release', () => {
    expect(compareSemverVersions('1.0.0-beta.2', '1.0.0')).toBe(-1);
    expect(compareSemverVersions('1.0.0', '1.0.0-beta.2')).toBe(1);
    expect(compareSemverVersions('1.0.0-beta.11', '1.0.0-beta.2')).toBe(1);
    expect(compareSemverVersions('1.0.0-alpha', '1.0.0-beta')).toBe(-1);
  });

  it('returns undefined when either side is invalid', () => {
    expect(compareSemverVersions('0.1.0', 'not-a-version')).toBeUndefined();
    expect(compareSemverVersions('', '0.1.0')).toBeUndefined();
  });
});
