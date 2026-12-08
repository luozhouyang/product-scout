import { describe, expect, it } from 'vitest';

import { assertMcpUrlIsSafe, isDnsResolutionFailure } from './transport.ts';

/**
 * The save-time SSRF pre-flight.
 *
 * Only provably-unsafe endpoints may reject a save. A host whose address is
 * merely unknown right now (DNS could not answer) must be tolerated, so an
 * offline user can still configure a server; `guarded-fetch` re-validates the
 * resolved IP on connect.
 */
describe('isDnsResolutionFailure', () => {
  it('tolerates only an unanswered lookup', () => {
    expect(isDnsResolutionFailure('dns_resolution_failed')).toBe(true);
  });

  it('never tolerates a known-unsafe reason', () => {
    for (const reason of [
      'dns_unsafe_address',
      'hostname_localhost',
      'hostname_local_domain',
      'ip_literal_unsafe',
      'connect_time_ip_rejected',
      'hostname_invalid',
      undefined,
    ]) {
      expect(isDnsResolutionFailure(reason)).toBe(false);
    }
  });
});

describe('assertMcpUrlIsSafe', () => {
  // These need no DNS answer, so they behave the same on any network.
  it('rejects loopback and private literal addresses', async () => {
    for (const url of ['https://127.0.0.1/mcp', 'https://localhost/mcp', 'https://10.0.0.5/mcp']) {
      await expect(assertMcpUrlIsSafe(url)).rejects.toMatchObject({ code: 'hostname_unsafe' });
    }
  });

  it('rejects a non-https endpoint', async () => {
    await expect(assertMcpUrlIsSafe('http://example.com/mcp')).rejects.toMatchObject({
      code: 'protocol_not_allowed',
    });
  });

  it('rejects a malformed url', async () => {
    await expect(assertMcpUrlIsSafe('not a url')).rejects.toMatchObject({ code: 'invalid_url' });
  });
});
