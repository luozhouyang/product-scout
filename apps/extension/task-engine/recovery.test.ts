import { beforeEach, describe, expect, it } from 'vitest';

import { CheckpointStore } from '../storage/checkpoint-store';
import { TaskStore } from '../storage/task-store';
import { recoverInterruptedTasks } from './recovery';

const NOW = '2026-12-07T00:00:00.000Z';

let store: TaskStore;
let checkpoints: CheckpointStore;

beforeEach(async () => {
  store = await TaskStore.open('recovery-test');
  checkpoints = await CheckpointStore.open('recovery-test');
});

describe('recoverInterruptedTasks', () => {
  it('requeues running tasks and materializes the checkpoint cursor', async () => {
    await store.put({
      taskId: 'task-1',
      status: 'running',
      recordsCollected: 4,
      updatedAt: NOW,
    });
    await checkpoints.save({
      taskId: 'task-1',
      updatedAt: NOW,
      cursor: 'page-3',
      pageIndex: 3,
    });

    const summary = await recoverInterruptedTasks({
      store,
      checkpoints,
      now: () => NOW,
    });

    expect(summary.recovered).toHaveLength(1);
    expect(summary.withCheckpoint).toEqual(['task-1']);
    const recovered = await store.get('task-1');
    expect(recovered).toMatchObject({
      status: 'accepted',
      checkpoint: 'page-3',
      recordsCollected: 4,
    });
  });

  it('is idempotent and leaves paused/completed tasks alone', async () => {
    await store.put({ taskId: 'running', status: 'running', recordsCollected: 0, updatedAt: NOW });
    await store.put({ taskId: 'paused', status: 'paused', recordsCollected: 0, updatedAt: NOW });
    await store.put({
      taskId: 'completed',
      status: 'completed',
      recordsCollected: 0,
      updatedAt: NOW,
    });

    const first = await recoverInterruptedTasks({ store, now: () => NOW });
    const second = await recoverInterruptedTasks({ store, now: () => NOW });

    expect(first.recovered.map((task) => task.taskId)).toEqual(['running']);
    expect(second.recovered).toEqual([]);
    expect((await store.get('paused'))?.status).toBe('paused');
    expect((await store.get('completed'))?.status).toBe('completed');
  });
});
