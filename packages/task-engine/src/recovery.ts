import { transition } from './state-machine.ts';
import type { TaskStore } from './persistence/task-store.ts';
import type { RecoveryReport } from './types.ts';

/**
 * Reconcile persisted state after an application restart.
 *
 * - `running` tasks are paused and their `running` steps go back to `pending`
 *   (retryCount is preserved, because recovery is not a retry).
 * - `waiting_for_browser` and `pending` tasks stay as they are.
 * - Terminal tasks are never listed by the store and are therefore untouched.
 * - `paused` tasks are left alone so repeated recovery passes are idempotent.
 */
export async function recoverTasks(
  store: TaskStore,
  now: Date | string = new Date(),
): Promise<RecoveryReport> {
  assertValidDate(now);

  const report: RecoveryReport = {
    pausedTaskIds: [],
    requeuedStepIds: [],
    skippedTaskIds: [],
  };

  for (const task of store.listRunnableTasks()) {
    if (task.status !== 'running') {
      report.skippedTaskIds.push(task.id);
      continue;
    }

    // Validate the lifecycle change through XState before persisting it.
    transition(task.status, 'paused');
    store.updateTask(task.id, { status: 'paused' });
    report.pausedTaskIds.push(task.id);

    for (const step of store.listSteps(task.id)) {
      if (step.status !== 'running') {
        continue;
      }

      // This is an administrative reset, not a normal task transition:
      // XState intentionally forbids running -> pending during execution.
      store.updateStep(step.id, { status: 'pending' });
      report.requeuedStepIds.push(step.id);
    }
  }

  return report;
}

function assertValidDate(value: Date | string): void {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('recoverTasks received an invalid timestamp');
  }
}
