import type { IDBPDatabase } from 'idb';

import {
  DATABASE_NAME,
  getDatabase,
  type ExtensionDatabase,
  type TaskRecord,
  type TaskStatus,
} from './db';

export type { TaskRecord, TaskStatus } from './db';

/**
 * Persists collection task lifecycle state in IndexedDB.
 *
 * Task state never lives in background memory: every transition is written
 * here first, then broadcast by the dispatcher.
 */
export class TaskStore {
  private constructor(private readonly db: IDBPDatabase<ExtensionDatabase>) {}

  static async open(name: string = DATABASE_NAME): Promise<TaskStore> {
    return new TaskStore(await getDatabase(name));
  }

  /** Idempotent upsert keyed by `taskId`. */
  async put(task: TaskRecord): Promise<void> {
    await this.db.put('tasks', task);
  }

  async get(taskId: string): Promise<TaskRecord | undefined> {
    return this.db.get('tasks', taskId);
  }

  async list(): Promise<TaskRecord[]> {
    return this.db.getAll('tasks');
  }

  async listByStatus(status: TaskStatus): Promise<TaskRecord[]> {
    return this.db.getAllFromIndex('tasks', 'by-status', status);
  }

  /** Oldest queue entry first, so recovered tasks are retried in order. */
  async nextAccepted(): Promise<TaskRecord | undefined> {
    const accepted = await this.listByStatus('accepted');
    return accepted.sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))[0];
  }

  async update(
    taskId: string,
    patch: Partial<Omit<TaskRecord, 'taskId'>>,
  ): Promise<TaskRecord | undefined> {
    const current = await this.get(taskId);
    if (current === undefined) {
      return undefined;
    }

    const next: TaskRecord = { ...current, ...patch, taskId };
    await this.put(next);
    return next;
  }

  async delete(taskId: string): Promise<void> {
    await this.db.delete('tasks', taskId);
  }

  async count(): Promise<number> {
    return this.db.count('tasks');
  }

  async clear(): Promise<void> {
    await this.db.clear('tasks');
  }
}
