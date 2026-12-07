import type { ResearchTask, ResearchTaskStep } from '@product-intelligence/contracts';
import { isAppError } from '@product-intelligence/shared';
import pRetry from 'p-retry';

import { transition } from './state-machine.ts';
import type { TaskScheduler } from './scheduler.ts';
import { TaskScheduler as DefaultTaskScheduler } from './scheduler.ts';
import type { ExecuteStepInput, StepExecutionResult, TaskExecutorOptions } from './types.ts';
import type { TaskStore } from './persistence/task-store.ts';

/**
 * Only errors that explicitly opt into retrying are retried. This avoids
 * hammering an endpoint after a schema bug or a deterministic extraction
 * failure.
 */
export function isRetryableError(error: unknown): boolean {
  if (isAppError(error)) {
    return error.retryable;
  }

  if (typeof error === 'object' && error !== null && 'retryable' in error) {
    return (error as { retryable?: unknown }).retryable === true;
  }

  return false;
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Run a step handler with p-retry backoff. Never throws: failures are returned
 * as a result so callers can persist them and decide the task-level outcome.
 */
export async function executeStep(input: ExecuteStepInput): Promise<StepExecutionResult> {
  const retries = Math.max(0, Math.floor(input.maxRetries));
  const retryDelayMs = Math.max(0, input.retryDelayMs);
  const startedAt = Date.now();
  let attempts = 0;

  try {
    const value = await pRetry(
      async () => {
        attempts += 1;
        return await input.handler();
      },
      {
        retries,
        factor: 2,
        minTimeout: retryDelayMs,
        maxTimeout: Math.max(retryDelayMs, 30_000),
        shouldRetry: ({ error }) => isRetryableError(error),
      },
    );

    return {
      ok: true,
      stepId: input.stepId,
      attempts,
      durationMs: Date.now() - startedAt,
      value,
    };
  } catch (error) {
    return {
      ok: false,
      stepId: input.stepId,
      attempts,
      durationMs: Date.now() - startedAt,
      error: toError(error),
    };
  }
}

/**
 * Binds step execution to persistence and the resource scheduler. The public
 * `execute` signature mirrors the task brief; retry/backoff is delegated to
 * `executeStep`.
 */
export class TaskExecutor {
  constructor(
    private readonly store: TaskStore,
    private readonly scheduler: TaskScheduler = new DefaultTaskScheduler(),
  ) {}

  async execute(
    task: ResearchTask,
    step: ResearchTaskStep,
    handler: () => unknown | Promise<unknown>,
    options: TaskExecutorOptions,
  ): Promise<StepExecutionResult> {
    // Validate both lifecycle changes before writing anything.
    transition(step.status, 'running');
    const resumingTask =
      task.status === 'pending' ||
      task.status === 'paused' ||
      task.status === 'waiting_for_browser';

    if (resumingTask) {
      transition(task.status, 'running');
      this.store.updateTask(task.id, { status: 'running', startedAt: nowIso() });
    }

    this.store.updateStep(step.id, { status: 'running', startedAt: nowIso() });

    const result = await this.scheduler.schedule(options.resource, () =>
      executeStep({
        stepId: step.id,
        handler,
        maxRetries: options.maxRetries,
        retryDelayMs: options.retryDelayMs,
      }),
    );

    const retryCount = step.retryCount + result.attempts - 1;
    const completedAt = nowIso();

    if (result.ok) {
      this.store.updateStep(step.id, {
        status: 'completed',
        output: result.value,
        completedAt,
        retryCount,
      });
    } else {
      this.store.updateStep(step.id, {
        status: 'failed',
        error: result.error.message,
        completedAt,
        retryCount,
      });
    }

    return result;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}
