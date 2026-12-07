import type { TaskStatus } from '@product-intelligence/contracts';
import { createMachine } from 'xstate';

type TaskEvent = { type: TaskStatus };

/**
 * XState owns the transition table. Statuses are the only events; sending a
 * status that the current state does not declare is an invalid transition.
 */
export const taskMachine = createMachine({
  id: 'task',
  initial: 'pending',
  types: {} as { events: TaskEvent },
  states: {
    pending: {
      on: {
        running: { target: 'running' },
        cancelled: { target: 'cancelled' },
      },
    },
    running: {
      on: {
        waiting_for_browser: { target: 'waiting_for_browser' },
        paused: { target: 'paused' },
        completed: { target: 'completed' },
        partial: { target: 'partial' },
        failed: { target: 'failed' },
        cancelled: { target: 'cancelled' },
      },
    },
    waiting_for_browser: {
      on: {
        running: { target: 'running' },
        paused: { target: 'paused' },
        failed: { target: 'failed' },
        cancelled: { target: 'cancelled' },
      },
    },
    paused: {
      on: {
        running: { target: 'running' },
        cancelled: { target: 'cancelled' },
      },
    },
    completed: {},
    partial: {},
    failed: {},
    cancelled: {},
  },
});

/** Whether XState accepts `current -> next` without throwing. */
export function canTransition(current: TaskStatus, next: TaskStatus): boolean {
  const snapshot = taskMachine.resolveState({ value: current });
  return snapshot.can({ type: next });
}

/**
 * Validate and return the next task status.
 *
 * @throws Error when XState has no transition for `current -> next`.
 */
export function transition(current: TaskStatus, next: TaskStatus): TaskStatus {
  if (!canTransition(current, next)) {
    throw new Error(`Invalid task transition: ${current} -> ${next}`);
  }

  return next;
}
