import type { TaskStatus } from '@product-intelligence/contracts';

export type { ResearchTask, ResearchTaskStep, TaskStatus } from '@product-intelligence/contracts';

/** Keys used to bound concurrency by the kind of resource an operation uses. */
export type ResourceKey =
  | 'browser_collection'
  | 'external_api'
  | 'llm'
  | 'sqlite_write'
  | 'cpu_analysis';

export interface StepExecutionSuccess {
  readonly ok: true;
  readonly stepId: string;
  readonly attempts: number;
  readonly durationMs: number;
  readonly value: unknown;
}

export interface StepExecutionFailure {
  readonly ok: false;
  readonly stepId: string;
  readonly attempts: number;
  readonly durationMs: number;
  readonly error: Error;
}

export type StepExecutionResult = StepExecutionSuccess | StepExecutionFailure;

export interface ExecuteStepInput {
  stepId: string;
  handler: () => unknown | Promise<unknown>;
  maxRetries: number;
  retryDelayMs: number;
}

export interface TaskExecutorOptions {
  maxRetries: number;
  retryDelayMs: number;
  resource: ResourceKey;
}

export interface RecoveryReport {
  /** Tasks moved from `running` to `paused`. */
  pausedTaskIds: string[];
  /** Steps moved from `running` back to `pending`. */
  requeuedStepIds: string[];
  /** Non-terminal tasks deliberately left untouched. */
  skippedTaskIds: string[];
}

/** Narrow a status to the set the recovery pass may leave alone. */
export type RecoverableTaskStatus = Extract<
  TaskStatus,
  'pending' | 'running' | 'waiting_for_browser' | 'paused'
>;
