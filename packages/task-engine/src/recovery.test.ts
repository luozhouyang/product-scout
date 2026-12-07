import { createDatabase } from '@product-intelligence/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SqliteTaskStore } from './persistence/sqlite-task-store.ts';
import { recoverTasks } from './recovery.ts';

let handle: ReturnType<typeof createDatabase>;
let store: SqliteTaskStore;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
  store = new SqliteTaskStore(handle.db);
});

afterEach(() => {
  handle.close();
});

function seedTask(
  id: string,
  status:
    | 'pending'
    | 'running'
    | 'waiting_for_browser'
    | 'paused'
    | 'completed'
    | 'partial'
    | 'failed'
    | 'cancelled',
): void {
  store.createTask({
    id,
    name: id,
    status,
    input: { goal: 'goal', platforms: ['etsy'] },
  });
}

describe('recoverTasks', () => {
  it('pauses running tasks and requeues their running steps without touching retry counts', async () => {
    seedTask('running-1', 'running');
    store.createStep({
      id: 'running-step',
      taskId: 'running-1',
      name: 'collect',
      status: 'running',
      retryCount: 2,
      startedAt: '2026-12-07T00:00:00.000Z',
    });
    store.createStep({
      id: 'completed-step',
      taskId: 'running-1',
      name: 'parse',
      status: 'completed',
      retryCount: 1,
    });

    const report = await recoverTasks(store, new Date('2026-12-07T02:00:00.000Z'));

    expect(report).toEqual({
      pausedTaskIds: ['running-1'],
      requeuedStepIds: ['running-step'],
      skippedTaskIds: [],
    });
    expect(store.getTask('running-1')?.status).toBe('paused');

    const steps = store.listSteps('running-1');
    expect(steps.find((step) => step.id === 'running-step')).toMatchObject({
      status: 'pending',
      retryCount: 2,
    });
    expect(steps.find((step) => step.id === 'completed-step')?.status).toBe('completed');
  });

  it('leaves waiting_for_browser, pending and terminal tasks untouched', async () => {
    seedTask('waiting-1', 'waiting_for_browser');
    store.createStep({
      id: 'waiting-step',
      taskId: 'waiting-1',
      name: 'browser',
      status: 'waiting_for_browser',
    });

    seedTask('pending-1', 'pending');
    store.createStep({ id: 'pending-step', taskId: 'pending-1', name: 'collect' });

    seedTask('completed-1', 'completed');
    store.createStep({
      id: 'completed-task-step',
      taskId: 'completed-1',
      name: 'collect',
      status: 'completed',
    });

    seedTask('failed-1', 'failed');
    seedTask('cancelled-1', 'cancelled');
    seedTask('partial-1', 'partial');

    const report = await recoverTasks(store, new Date('2026-12-07T02:00:00.000Z'));

    expect(report).toMatchObject({
      pausedTaskIds: [],
      requeuedStepIds: [],
    });
    expect([...report.skippedTaskIds].sort()).toEqual(['pending-1', 'waiting-1']);

    expect(store.getTask('waiting-1')?.status).toBe('waiting_for_browser');
    expect(store.listSteps('waiting-1')[0]?.status).toBe('waiting_for_browser');

    expect(store.getTask('pending-1')?.status).toBe('pending');
    expect(store.listSteps('pending-1')[0]?.status).toBe('pending');

    expect(store.getTask('completed-1')?.status).toBe('completed');
    expect(store.listSteps('completed-1')[0]?.status).toBe('completed');

    expect(store.getTask('failed-1')?.status).toBe('failed');
    expect(store.getTask('cancelled-1')?.status).toBe('cancelled');
    expect(store.getTask('partial-1')?.status).toBe('partial');
  });

  it('does not pause paused tasks on a repeated recovery pass', async () => {
    seedTask('paused-1', 'paused');
    store.createStep({
      id: 'paused-step',
      taskId: 'paused-1',
      name: 'collect',
      status: 'pending',
    });

    const report = await recoverTasks(store, new Date('2026-12-07T02:00:00.000Z'));

    expect(report.pausedTaskIds).toEqual([]);
    expect(report.requeuedStepIds).toEqual([]);
    expect(report.skippedTaskIds).toEqual(['paused-1']);
    expect(store.getTask('paused-1')?.status).toBe('paused');
    expect(store.listSteps('paused-1')[0]?.status).toBe('pending');
  });

  it('requeues a running step left behind on an already-paused task', async () => {
    seedTask('paused-1', 'paused');
    store.createStep({
      id: 'stuck-step',
      taskId: 'paused-1',
      name: 'collect',
      status: 'running',
      retryCount: 3,
    });

    const report = await recoverTasks(store, new Date('2026-12-07T02:00:00.000Z'));

    expect(report).toEqual({
      pausedTaskIds: [],
      requeuedStepIds: ['stuck-step'],
      skippedTaskIds: [],
    });
    expect(store.getTask('paused-1')?.status).toBe('paused');
    expect(store.listSteps('paused-1')[0]).toMatchObject({
      status: 'pending',
      retryCount: 3,
    });
  });

  it('is idempotent across repeated recovery passes', async () => {
    seedTask('running-1', 'running');
    store.createStep({
      id: 'running-step',
      taskId: 'running-1',
      name: 'collect',
      status: 'running',
    });

    const first = await recoverTasks(store, new Date('2026-12-07T02:00:00.000Z'));
    const second = await recoverTasks(store, new Date('2026-12-07T03:00:00.000Z'));

    expect(first).toEqual({
      pausedTaskIds: ['running-1'],
      requeuedStepIds: ['running-step'],
      skippedTaskIds: [],
    });
    expect(second).toEqual({
      pausedTaskIds: [],
      requeuedStepIds: [],
      skippedTaskIds: ['running-1'],
    });
    expect(store.getTask('running-1')?.status).toBe('paused');
    expect(store.listSteps('running-1')[0]?.status).toBe('pending');
  });

  it('pages through more runnable tasks than the store default limit', async () => {
    for (let index = 0; index < 105; index += 1) {
      seedTask(`running-${index}`, 'running');
    }

    const report = await recoverTasks(store, new Date('2026-12-07T02:00:00.000Z'));

    expect(report.pausedTaskIds).toHaveLength(105);
    expect(report.skippedTaskIds).toEqual([]);
    expect(store.getTask('running-104')?.status).toBe('paused');
  });

  it('accepts an ISO timestamp and rejects an invalid one', async () => {
    await expect(recoverTasks(store, 'not-a-date')).rejects.toThrow('invalid timestamp');

    const report = await recoverTasks(store, '2026-12-07T02:00:00.000Z');
    expect(report).toEqual({
      pausedTaskIds: [],
      requeuedStepIds: [],
      skippedTaskIds: [],
    });
  });
});
