import type {
  CollectAction,
  CollectPlatform,
  MessageEnvelope,
} from '@product-intelligence/contracts';
import { newId } from '@product-intelligence/shared';

import type { TaskRecord, TaskStatus } from '../storage/db';
import type { TaskStore } from '../storage/task-store';

export interface AcceptTaskInput {
  /** Optional idempotency key supplied by the desktop host. */
  taskId?: string | undefined;
  name?: string | undefined;
  platform: CollectPlatform;
  action: CollectAction;
  query?: string | undefined;
  url: string;
  maxItems?: number | undefined;
  checkpoint?: string | undefined;
}

export interface TaskDispatcherOptions {
  store: TaskStore;
  now?: () => string;
  /** Called after the new state is persisted, never before. */
  onChange?: (task: TaskRecord) => void;
}

export interface TerminalTransition {
  task: TaskRecord;
  /** True only for the call that performed the transition. */
  changed: boolean;
}

const PAUSABLE: ReadonlySet<TaskStatus> = new Set(['accepted', 'running']);
const RESUMABLE: ReadonlySet<TaskStatus> = new Set(['paused']);
const CANCELLABLE: ReadonlySet<TaskStatus> = new Set(['accepted', 'running', 'paused']);
const TERMINAL: ReadonlySet<TaskStatus> = new Set(['completed', 'failed', 'cancelled']);

/**
 * Owns task lifecycle transitions.
 *
 * Every transition is persisted to IndexedDB before `onChange` runs, so the
 * background worker can be torn down at any moment without losing task state.
 */
export class TaskDispatcher {
  private readonly store: TaskStore;
  private readonly now: () => string;
  private readonly onChange: ((task: TaskRecord) => void) | undefined;

  constructor(options: TaskDispatcherOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => new Date().toISOString());
    this.onChange = options.onChange;
  }

  /** Idempotent: re-accepting an existing `taskId` returns the stored task. */
  async accept(input: AcceptTaskInput): Promise<TaskRecord> {
    const taskId = input.taskId ?? newId();
    const existing = await this.store.get(taskId);
    if (existing !== undefined) {
      return existing;
    }

    const timestamp = this.now();
    const task: TaskRecord = {
      taskId,
      status: 'accepted',
      name: input.name ?? defaultTaskName(input),
      platform: input.platform,
      action: input.action,
      recordsCollected: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(input.query === undefined ? {} : { query: input.query }),
      url: input.url,
      ...(input.maxItems === undefined ? {} : { maxItems: input.maxItems }),
      ...(input.checkpoint === undefined ? {} : { checkpoint: input.checkpoint }),
    };

    await this.store.put(task);
    this.notify(task);
    return task;
  }

  async pause(taskId: string): Promise<TaskRecord | undefined> {
    return this.transition(taskId, 'paused', PAUSABLE);
  }

  async resume(taskId: string): Promise<TaskRecord | undefined> {
    return this.transition(taskId, 'accepted', RESUMABLE);
  }

  async cancel(taskId: string): Promise<TaskRecord | undefined> {
    return this.transition(taskId, 'cancelled', CANCELLABLE);
  }

  async markRunning(taskId: string): Promise<TaskRecord | undefined> {
    return this.transition(taskId, 'running', new Set<TaskStatus>(['accepted']));
  }

  async complete(taskId: string): Promise<TaskRecord | undefined> {
    return this.transition(taskId, 'completed', new Set<TaskStatus>(['accepted', 'running']));
  }

  async fail(taskId: string, error: string, errorCode?: string): Promise<TaskRecord | undefined> {
    return this.transition(taskId, 'failed', new Set<TaskStatus>(['accepted', 'running']), {
      error,
      ...(errorCode === undefined ? {} : { errorCode }),
    });
  }

  /**
   * Atomically completes an active task and reports whether *this* call made
   * the transition. Concurrent callers therefore emit at most one terminal
   * envelope (the pre-check/complete split was racy across IndexedDB
   * transactions).
   */
  async completeOnce(taskId: string): Promise<TerminalTransition | undefined> {
    return this.terminalOnce(taskId, 'completed');
  }

  /** Atomic failure counterpart of `completeOnce`. */
  async failOnce(
    taskId: string,
    error: string,
    errorCode?: string,
  ): Promise<TerminalTransition | undefined> {
    return this.terminalOnce(taskId, 'failed', {
      error,
      ...(errorCode === undefined ? {} : { errorCode }),
    });
  }

  private async terminalOnce(
    taskId: string,
    status: 'completed' | 'failed',
    patch: Partial<Omit<TaskRecord, 'taskId' | 'status'>> = {},
  ): Promise<TerminalTransition | undefined> {
    const result = await this.store.mutate(taskId, (current) => {
      if (current.status !== 'accepted' && current.status !== 'running') {
        return null;
      }

      return {
        ...current,
        ...patch,
        taskId,
        status,
        updatedAt: this.now(),
      };
    });

    if (result.record === undefined) {
      return undefined;
    }
    if (result.changed) {
      this.notify(result.record);
    }
    return { task: result.record, changed: result.changed };
  }

  /** Persists accumulated progress and the next resume checkpoint. */
  async recordProgress(
    taskId: string,
    update: { recordsCollected: number; resultCount?: number; checkpoint?: string },
  ): Promise<TaskRecord | undefined> {
    const result = await this.store.mutate(taskId, (current) => {
      if (TERMINAL.has(current.status)) {
        return null;
      }

      return {
        ...current,
        recordsCollected: update.recordsCollected,
        updatedAt: this.now(),
        ...(update.resultCount === undefined ? {} : { resultCount: update.resultCount }),
        ...(update.checkpoint === undefined ? {} : { checkpoint: update.checkpoint }),
      };
    });

    if (result.record !== undefined && result.changed) {
      this.notify(result.record);
    }
    return result.record;
  }

  async get(taskId: string): Promise<TaskRecord | undefined> {
    return this.store.get(taskId);
  }

  async list(): Promise<TaskRecord[]> {
    return this.store.list();
  }

  private async transition(
    taskId: string,
    status: TaskStatus,
    allowed: ReadonlySet<TaskStatus>,
    patch: Partial<Omit<TaskRecord, 'taskId' | 'status'>> = {},
  ): Promise<TaskRecord | undefined> {
    const result = await this.store.mutate(taskId, (current) => {
      if (!allowed.has(current.status)) {
        return null;
      }

      return {
        ...current,
        ...patch,
        taskId,
        status,
        updatedAt: this.now(),
      };
    });

    if (result.record !== undefined && result.changed) {
      this.notify(result.record);
    }
    return result.record;
  }

  private notify(task: TaskRecord): void {
    if (this.onChange === undefined) {
      return;
    }

    try {
      this.onChange(task);
    } catch (error) {
      console.error('[dispatcher] task change listener failed', error);
    }
  }
}

function defaultTaskName(input: AcceptTaskInput): string {
  const suffix = input.query === undefined || input.query === '' ? '' : `: ${input.query}`;
  return `${input.platform} ${input.action}${suffix}`;
}

/**
 * Builds the terminal `task.completed` envelope.
 *
 * Completion is emitted only after the dispatcher persisted the task, so a
 * desktop restart that misses the frame can still see the terminal state in
 * IndexedDB the next time the worker starts.
 */
export function taskCompletedEnvelope(
  task: TaskRecord,
  now: string = new Date().toISOString(),
): MessageEnvelope {
  return {
    id: newId(),
    version: '1',
    type: 'task.completed',
    timestamp: now,
    source: 'extension',
    target: 'desktop',
    correlationId: task.taskId,
    payload: { taskId: task.taskId },
  };
}

/** Terminal failure envelope, emitted only after the failure is persisted. */
export function taskFailedEnvelope(
  task: TaskRecord,
  error: string,
  now: string = new Date().toISOString(),
): MessageEnvelope {
  return {
    id: newId(),
    version: '1',
    type: 'task.failed',
    timestamp: now,
    source: 'extension',
    target: 'desktop',
    correlationId: task.taskId,
    payload: {
      taskId: task.taskId,
      error,
      ...(task.errorCode === undefined ? {} : { errorCode: task.errorCode }),
    },
  };
}
