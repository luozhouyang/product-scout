import { cpus } from 'node:os';

import { describe, expect, it } from 'vitest';

import { TaskScheduler, defaultResourceLimits } from './scheduler.ts';

describe('TaskScheduler', () => {
  it('uses conservative default resource limits', () => {
    expect(defaultResourceLimits.browser_collection).toBe(1);
    expect(defaultResourceLimits.external_api).toBe(2);
    expect(defaultResourceLimits.llm).toBe(2);
    expect(defaultResourceLimits.sqlite_write).toBe(1);
    expect(defaultResourceLimits.cpu_analysis).toBe(Math.max(1, Math.floor(cpus().length / 2)));
  });

  it('serializes browser collection work', async () => {
    const scheduler = new TaskScheduler();
    let active = 0;
    let peak = 0;

    await Promise.all(
      Array.from({ length: 5 }, () =>
        scheduler.schedule('browser_collection', async () => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
        }),
      ),
    );

    expect(peak).toBe(1);
  });

  it('limits external api work to the configured concurrency', async () => {
    const scheduler = new TaskScheduler({ external_api: 2 });
    let active = 0;
    let peak = 0;

    await Promise.all(
      Array.from({ length: 6 }, () =>
        scheduler.schedule('external_api', async () => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 10));
          active -= 1;
        }),
      ),
    );

    expect(peak).toBe(2);
  });

  it('propagates task results and errors', async () => {
    const scheduler = new TaskScheduler();

    await expect(scheduler.schedule('llm', async () => 'value')).resolves.toBe('value');
    await expect(
      scheduler.schedule('llm', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  it('resolves onIdle after queued work drains', async () => {
    const scheduler = new TaskScheduler({ sqlite_write: 1 });
    const order: string[] = [];

    void scheduler.schedule('sqlite_write', async () => {
      order.push('first');
    });
    void scheduler.schedule('sqlite_write', async () => {
      order.push('second');
    });

    await scheduler.onIdle();
    expect(order).toEqual(['first', 'second']);
  });

  it('normalizes overrides and reports the effective limit', () => {
    const scheduler = new TaskScheduler({
      external_api: 0,
      llm: Number.NaN,
      browser_collection: 2.9,
    });

    expect(scheduler.getLimit('external_api')).toBe(1);
    expect(scheduler.getLimit('llm')).toBe(defaultResourceLimits.llm);
    expect(scheduler.getLimit('browser_collection')).toBe(2);
    expect(scheduler.pending('llm')).toBe(0);
  });
});
