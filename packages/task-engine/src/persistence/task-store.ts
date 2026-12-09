import type {
  ResearchTask,
  ResearchTaskInput,
  ResearchTaskStep,
  TaskStatus,
} from '@product-scout/contracts';

export interface CreateTaskInput {
  id: string;
  name: string;
  input: ResearchTaskInput;
  status?: TaskStatus;
  platforms?: string[];
  progress?: number;
  startedAt?: string;
  completedAt?: string;
  createdAt?: string;
}

export interface UpdateTaskInput {
  name?: string;
  status?: TaskStatus;
  input?: ResearchTaskInput;
  platforms?: string[];
  progress?: number;
  startedAt?: string;
  completedAt?: string;
}

export interface CreateStepInput {
  id: string;
  taskId: string;
  name: string;
  status?: TaskStatus;
  input?: unknown;
  output?: unknown;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  retryCount?: number;
  createdAt?: string;
}

export interface UpdateStepInput {
  name?: string;
  status?: TaskStatus;
  input?: unknown;
  output?: unknown;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  retryCount?: number;
}

export interface RecoverTaskResult {
  /** Whether the task itself moved from `running` to `paused`. */
  paused: boolean;
  /** Steps moved from `running` back to `pending`. */
  requeuedStepIds: string[];
}

/**
 * Persistence boundary for the research task engine. Implementations are
 * synchronous because the desktop build uses a single local SQLite writer.
 *
 * Status writes go through the state machine at this boundary, so callers
 * cannot persist an invalid transition by calling `updateTask`/`updateStep`
 * directly. Recovery is the one administrative exception and uses
 * `recoverTask`, whose pause + step requeue happens atomically.
 */
export interface TaskStore {
  createTask(input: CreateTaskInput): ResearchTask;
  /**
   * Creates the task and all of its steps atomically: a failing step insert
   * rolls the task back. Use this to enqueue a task whose step list is known
   * up front (for example Quick Add).
   */
  createTaskWithSteps(input: CreateTaskInput, steps: CreateStepInput[]): ResearchTask;
  getTask(id: string): ResearchTask | undefined;
  updateTask(id: string, patch: UpdateTaskInput): void;

  createStep(input: CreateStepInput): ResearchTaskStep;
  updateStep(id: string, patch: UpdateStepInput): void;
  listSteps(taskId: string): ResearchTaskStep[];

  /**
   * Atomically move the oldest pending step of a non-terminal task
   * (optionally scoped to one task) to `running` and return it. Returns
   * `undefined` when nothing is claimable.
   */
  claimNextStep(taskId?: string): ResearchTaskStep | undefined;

  /**
   * Non-terminal tasks (pending, running, waiting_for_browser, paused), oldest
   * first. Scheduling decides which of those are actually startable.
   */
  listRunnableTasks(limit?: number, offset?: number): ResearchTask[];

  /**
   * Recovery primitive: in one transaction, requeue every `running` step of
   * the task and pause the task if it is `running`. Terminal tasks are not
   * paused, but their running steps are still requeued. Idempotent.
   */
  recoverTask(taskId: string): RecoverTaskResult;
}
