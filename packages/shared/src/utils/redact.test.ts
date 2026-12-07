import { describe, expect, it } from 'vitest';

import { REDACTED, redactSecrets } from './redact.ts';

describe('redactSecrets', () => {
  it('redacts common credential keys', () => {
    expect(redactSecrets({ password: 'x', secret: 'y', session: 'z', safe: 'visible' })).toEqual({
      password: REDACTED,
      secret: REDACTED,
      session: REDACTED,
      safe: 'visible',
    });
  });

  it('redacts credentials recursively without mutating the input', () => {
    const input = {
      apiKey: 'sk-secret',
      headers: { authorization: 'Bearer secret', cookie: 'cookie-secret' },
      nested: { token: 'token-secret', private_key: 'pk', accessKey: 'ak' },
      safe: 'visible',
    };

    const output = redactSecrets(input);
    const serialized = JSON.stringify(output);

    expect(output).not.toBe(input);
    expect(input.apiKey).toBe('sk-secret');
    expect(serialized).not.toContain('sk-secret');
    expect(serialized).not.toContain('Bearer secret');
    expect(serialized).not.toContain('cookie-secret');
    expect(serialized).not.toContain('token-secret');
    expect(serialized).not.toContain('"pk"');
    expect(serialized).not.toContain('"ak"');
    expect(serialized).toContain('visible');
    expect(output).toEqual({
      apiKey: REDACTED,
      headers: { authorization: REDACTED, cookie: REDACTED },
      nested: { token: REDACTED, private_key: REDACTED, accessKey: REDACTED },
      safe: 'visible',
    });
  });
});
