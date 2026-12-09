import { describe, expect, it } from 'vitest';

import { RateLimiter } from './ratelimit.ts';

describe('RateLimiter', () => {
  it('allows calls up to the configured rate', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 3 });
    await expect(limiter.acquire('ss')).resolves.toBeUndefined();
    await expect(limiter.acquire('ss')).resolves.toBeUndefined();
    await expect(limiter.acquire('ss')).resolves.toBeUndefined();
  });

  it('rejects when the bucket is empty', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 1 });
    await limiter.acquire('ss');
    await expect(limiter.acquire('ss')).rejects.toMatchObject({ code: 'MCP_RATE_LIMITED' });
  });

  it('refills over time using the injected clock', async () => {
    let now = 0;
    const limiter = new RateLimiter({ requestsPerMinute: 1, now: () => now });
    await limiter.acquire('ss');
    await expect(limiter.acquire('ss')).rejects.toMatchObject({ code: 'MCP_RATE_LIMITED' });

    // One token refills over 60 s for a 1/min bucket.
    now = 60_000;
    await expect(limiter.acquire('ss')).resolves.toBeUndefined();
  });

  it('keeps buckets independent per server', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 1 });
    await limiter.acquire('a');
    await expect(limiter.acquire('b')).resolves.toBeUndefined();
  });

  it('treats a zero rate as unlimited only when explicitly configured', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 0 });
    await expect(limiter.acquire('ss')).resolves.toBeUndefined();
  });
});
