import type {
  ResearchTask,
  ResearchTaskInput,
  ResearchTaskStep,
  TaskStatus,
} from '@product-intelligence/contracts';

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

/**
 * Persistence boundary for the research task engine. Implementations are
 * synchronous because the desktop build uses a single local SQLite writer.
 */
export interface TaskStore {
  createTask(input: CreateTaskInput): ResearchTask;
  getTask(id: string): ResearchTask | undefined;
  updateTask(id: string, patch: UpdateTaskInput): void;

  createStep(input: CreateStepInput): ResearchTaskStep;
  updateStep(id: string, patch: UpdateStepInput): void;
  listSteps(taskId: string): ResearchTaskStep[];

  /**
   * Atomically move the oldest pending step (optionally scoped to one task) to
   * `running` and return it. Returns `undefined` when nothing is claimable.
   */
  claimNextStep(taskId?: string): ResearchTaskStep | undefined;

  /**
   * Non-terminal tasks (pending, running, waiting_for_browser, paused), oldest
   * first. Scheduling decides which of those are actually startable.
   */
  listRunnableTasks(limit?: number): ResearchTask[];
}
