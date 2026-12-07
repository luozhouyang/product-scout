import { cpus } from 'node:os';

import PQueue from 'p-queue';

import type { ResourceKey } from './types.ts';

/** Conservative defaults from architecture §14.4. */
export const defaultResourceLimits = {
  browser_collection: 1,
  external_api: 2,
  llm: 2,
  sqlite_write: 1,
  cpu_analysis: Math.max(1, Math.floor(cpus().length / 2)),
} as const satisfies Record<ResourceKey, number>;

export type ResourceLimits = Partial<Record<ResourceKey, number>>;

/**
 * One p-queue per resource key. Work for the same key is bounded by that
 * key's concurrency; different resources run independently.
 */
export class TaskScheduler {
  private readonly limits: Record<ResourceKey, number>;
  private readonly queues = new Map<ResourceKey, PQueue>();

  constructor(overrides: ResourceLimits = {}) {
    const limits = {} as Record<ResourceKey, number>;
    for (const resource of Object.keys(defaultResourceLimits) as ResourceKey[]) {
      limits[resource] = normalizeLimit(overrides[resource], defaultResourceLimits[resource]);
    }
    this.limits = limits;
  }

  getLimit(resource: ResourceKey): number {
    return this.limits[resource];
  }

  /**
   * Queue work under a resource key. A cleared queue can resolve with
   * `undefined`; that is not expected in normal engine use.
   */
  async schedule<T>(resource: ResourceKey, task: () => Promise<T>): Promise<T> {
    const result = await this.getQueue(resource).add(task);
    return result as T;
  }

  /** Number of queued plus active jobs for a resource. */
  pending(resource: ResourceKey): number {
    return this.getQueue(resource).size + this.getQueue(resource).pending;
  }

  /** Resolves once every queue has drained. */
  async onIdle(): Promise<void> {
    await Promise.all([...this.queues.values()].map((queue) => queue.onIdle()));
  }

  private getQueue(resource: ResourceKey): PQueue {
    const existing = this.queues.get(resource);
    if (existing !== undefined) {
      return existing;
    }

    const queue = new PQueue({ concurrency: this.limits[resource] });
    this.queues.set(resource, queue);
    return queue;
  }
}

/**
 * Processes should share one scheduler: a scheduler owns one queue per
 * resource, so separate instances would multiply the conservative limits.
 * `TaskExecutor` defaults to this singleton.
 */
export const sharedTaskScheduler = new TaskScheduler();

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(1, Math.floor(value));
}
