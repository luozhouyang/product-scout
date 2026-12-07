import { beforeEach, describe, expect, it } from 'vitest';

import type { TaskRecord } from '../storage/db';
import { TaskStore } from '../storage/task-store';
import { TaskDispatcher, taskCompletedEnvelope, taskFailedEnvelope } from './dispatcher';

const NOW = '2026-12-07T00:00:00.000Z';

let store: TaskStore;
let dispatcher: TaskDispatcher;
let changes: TaskRecord[];

beforeEach(async () => {
  store = await TaskStore.open('dispatcher-test');
  changes = [];
  dispatcher = new TaskDispatcher({
    store,
    now: () => NOW,
    onChange: (task) => {
      changes.push(task);
    },
  });
});

function input(taskId = 'task-1') {
  return {
    taskId,
    platform: 'etsy' as const,
    action: 'search' as const,
    url: 'https://www.etsy.com/search?q=test',
    query: 'test',
  };
}

describe('TaskDispatcher', () => {
  it('accepts a task, persists before notifying, and is idempotent', async () => {
    const task = await dispatcher.accept(input());
    expect(task).toMatchObject({ taskId: 'task-1', status: 'accepted', recordsCollected: 0 });
    expect(await store.get('task-1')).toMatchObject({ status: 'accepted' });
    expect(changes).toHaveLength(1);

    const again = await dispatcher.accept(input());
    expect(again.status).toBe('accepted');
    expect(changes).toHaveLength(1);
    expect(await store.count()).toBe(1);
  });

  it('transitions pause → resume → cancel and ignores invalid transitions', async () => {
    await dispatcher.accept(input());

    expect((await dispatcher.pause('task-1'))?.status).toBe('paused');
    // Pausing again is a no-op, not an error.
    expect((await dispatcher.pause('task-1'))?.status).toBe('paused');
    expect((await dispatcher.resume('task-1'))?.status).toBe('accepted');
    expect((await dispatcher.cancel('task-1'))?.status).toBe('cancelled');
    expect((await dispatcher.cancel('task-1'))?.status).toBe('cancelled');
    expect((await dispatcher.pause('task-1'))?.status).toBe('cancelled');
    expect((await dispatcher.resume('task-1'))?.status).toBe('cancelled');
  });

  it('returns undefined for an unknown task', async () => {
    expect(await dispatcher.pause('missing')).toBeUndefined();
    expect(await dispatcher.cancel('missing')).toBeUndefined();
    expect(await dispatcher.recordProgress('missing', { recordsCollected: 1 })).toBeUndefined();
  });

  it('does not lose concurrent state transitions', async () => {
    await dispatcher.accept(input());
    await dispatcher.markRunning('task-1');

    // Both mutations run against the same task at once; IndexedDB must
    // serialize them instead of resurrecting the earlier status.
    await Promise.all([
      dispatcher.pause('task-1'),
      dispatcher.recordProgress('task-1', { recordsCollected: 5, resultCount: 1 }),
      dispatcher.cancel('task-1'),
    ]);

    const stored = await store.get('task-1');
    expect(stored?.status).toBe('cancelled');

    // A progress write after cancellation must not resurrect the task.
    await dispatcher.recordProgress('task-1', { recordsCollected: 99 });
    expect((await store.get('task-1'))?.status).toBe('cancelled');
    expect((await store.get('task-1'))?.recordsCollected).not.toBe(99);
  });

  it('only notifies after the state is readable from the store', async () => {
    let resolveSeen: (task: TaskRecord | undefined) => void = () => undefined;
    const seen = new Promise<TaskRecord | undefined>((resolve) => {
      resolveSeen = resolve;
    });
    dispatcher = new TaskDispatcher({
      store,
      now: () => NOW,
      onChange: (task) => {
        void store.get(task.taskId).then(resolveSeen);
      },
    });

    await dispatcher.accept(input());
    await expect(seen).resolves.toMatchObject({ status: 'accepted' });
  });

  it('builds a task.completed envelope after the terminal state is persisted', async () => {
    await dispatcher.accept(input());
    await dispatcher.markRunning('task-1');
    const task = await dispatcher.complete('task-1');

    expect(task).toMatchObject({ status: 'completed' });
    expect(await store.get('task-1')).toMatchObject({ status: 'completed' });
    expect(taskCompletedEnvelope(task!, NOW)).toMatchObject({
      version: '1',
      type: 'task.completed',
      timestamp: NOW,
      source: 'extension',
      target: 'desktop',
      correlationId: 'task-1',
      payload: { taskId: 'task-1' },
    });
  });

  it('persists a failure error code and carries it on task.failed', async () => {
    await dispatcher.accept(input());
    await dispatcher.markRunning('task-1');

    const outcome = await dispatcher.failOnce('task-1', 'page blocked', 'EXTRACTION_FAILED');
    expect(outcome).toMatchObject({
      changed: true,
      task: { status: 'failed', error: 'page blocked', errorCode: 'EXTRACTION_FAILED' },
    });

    expect(await store.get('task-1')).toMatchObject({
      status: 'failed',
      errorCode: 'EXTRACTION_FAILED',
    });
    expect(taskFailedEnvelope(outcome!.task, 'page blocked', NOW)).toMatchObject({
      type: 'task.failed',
      payload: { taskId: 'task-1', error: 'page blocked', errorCode: 'EXTRACTION_FAILED' },
    });
  });

  it('lets only one concurrent terminal transition win', async () => {
    await dispatcher.accept(input());
    await dispatcher.markRunning('task-1');

    const outcomes = await Promise.all([
      dispatcher.completeOnce('task-1'),
      dispatcher.completeOnce('task-1'),
    ]);

    expect(outcomes.filter((outcome) => outcome?.changed === true)).toHaveLength(1);
    expect((await store.get('task-1'))?.status).toBe('completed');

    const failed = await dispatcher.failOnce('task-1', 'too late');
    expect(failed?.changed).toBe(false);
    expect((await store.get('task-1'))?.status).toBe('completed');

    const task = await store.get('task-1');
    expect(taskFailedEnvelope(task!, 'captcha', NOW)).toMatchObject({
      type: 'task.failed',
      correlationId: 'task-1',
      payload: { taskId: 'task-1', error: 'captcha' },
    });
  });
});
