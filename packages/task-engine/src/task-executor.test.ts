import { createDatabase } from '@product-intelligence/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskExecutor } from './executor.ts';
import { SqliteTaskStore } from './persistence/sqlite-task-store.ts';
import { TaskScheduler } from './scheduler.ts';

let handle: ReturnType<typeof createDatabase>;
let store: SqliteTaskStore;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
  store = new SqliteTaskStore(handle.db);
});

afterEach(() => {
  handle.close();
});

function seed(): void {
  store.createTask({
    id: 'task-1',
    name: 'Research',
    input: { goal: 'goal', platforms: ['etsy'] },
  });
  store.createStep({ id: 'step-1', taskId: 'task-1', name: 'collect' });
}

describe('TaskExecutor', () => {
  it('persists a successful step and moves the task to running', async () => {
    seed();
    const executor = new TaskExecutor(store, new TaskScheduler());
    const task = store.getTask('task-1');
    const step = store.listSteps('task-1')[0];
    if (task === undefined || step === undefined) {
      throw new Error('seed failed');
    }

    const result = await executor.execute(task, step, async () => ({ listings: 3 }), {
      maxRetries: 2,
      retryDelayMs: 0,
      resource: 'sqlite_write',
    });

    expect(result).toMatchObject({ ok: true, attempts: 1 });
    expect(store.getTask('task-1')?.status).toBe('running');
    expect(store.listSteps('task-1')[0]).toMatchObject({
      status: 'completed',
      output: { listings: 3 },
      retryCount: 0,
    });
  });

  it('persists a failed step after retry exhaustion', async () => {
    seed();
    const executor = new TaskExecutor(store, new TaskScheduler());
    const task = store.getTask('task-1');
    const step = store.listSteps('task-1')[0];
    if (task === undefined || step === undefined) {
      throw new Error('seed failed');
    }

    const handler = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('rate limited'), { retryable: true }));

    const result = await executor.execute(task, step, handler, {
      maxRetries: 2,
      retryDelayMs: 0,
      resource: 'external_api',
    });

    expect(result).toMatchObject({ ok: false, attempts: 3 });
    expect(handler).toHaveBeenCalledTimes(3);
    expect(store.listSteps('task-1')[0]).toMatchObject({
      status: 'failed',
      error: 'rate limited',
      retryCount: 2,
    });
  });
});
