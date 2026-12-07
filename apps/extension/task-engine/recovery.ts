import type { TaskRecord } from '../storage/db';
import type { CheckpointStore } from '../storage/checkpoint-store';
import type { TaskStore } from '../storage/task-store';

export interface RecoverInterruptedTasksOptions {
  store: TaskStore;
  checkpoints?: CheckpointStore;
  now?: () => string;
}

export interface RecoverySummary {
  recovered: TaskRecord[];
  /** Tasks that kept a resumable checkpoint. */
  withCheckpoint: string[];
}

/**
 * Requeues tasks that were running when the browser or extension stopped.
 *
 * MV3 may terminate the background worker at any time, so `running` is only a
 * hint. On startup those tasks are moved back to `accepted`; the scheduler then
 * starts them again from their persisted checkpoint. Repeated runs are
 * idempotent because no task remains `running` after the first pass.
 */
export async function recoverInterruptedTasks(
  options: RecoverInterruptedTasksOptions,
): Promise<RecoverySummary> {
  const now = options.now ?? (() => new Date().toISOString());
  const interrupted = await options.store.listByStatus('running');
  const recovered: TaskRecord[] = [];
  const withCheckpoint: string[] = [];

  for (const task of interrupted) {
    const checkpointRecord = await options.checkpoints?.get(task.taskId);
    const checkpoint = task.checkpoint ?? checkpointRecord?.cursor;

    const next: TaskRecord = {
      ...task,
      status: 'accepted',
      updatedAt: now(),
      ...(checkpoint === undefined ? {} : { checkpoint }),
    };
    await options.store.put(next);
    recovered.push(next);

    if (checkpointRecord !== undefined || checkpoint !== undefined) {
      withCheckpoint.push(task.taskId);
    }
  }

  return { recovered, withCheckpoint };
}
