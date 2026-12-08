import type {
  ResearchListInput,
  ResearchTask,
  ResearchTaskInput,
  ResearchTaskStep,
} from '@product-intelligence/contracts';
import type { ResearchRepository } from '@product-intelligence/database';
import type { TaskStore } from '@product-intelligence/task-engine';

import type { CollectionService } from './collection-service.ts';

export interface ResearchServiceOptions {
  tasks: TaskStore;
  research: ResearchRepository;
  collection: CollectionService;
}

/**
 * Facade used by the `research.*` IPC handlers.
 *
 * Task creation/step planning and the collection lifecycle stay in
 * `CollectionService`; this service adds the listing/query view and keeps the
 * IPC layer free of persistence details.
 */
export class ResearchService {
  private readonly tasks: TaskStore;
  private readonly repository: ResearchRepository;
  private readonly collection: CollectionService;

  constructor(options: ResearchServiceOptions) {
    this.tasks = options.tasks;
    this.repository = options.research;
    this.collection = options.collection;
  }

  create(input: ResearchTaskInput): Promise<ResearchTask> {
    return this.collection.createTask(input);
  }

  start(taskId: string): Promise<ResearchTask> {
    return this.collection.start(taskId);
  }

  pause(taskId: string): Promise<ResearchTask> {
    return this.collection.pause(taskId);
  }

  resume(taskId: string): Promise<ResearchTask> {
    return this.collection.resume(taskId);
  }

  cancel(taskId: string): Promise<ResearchTask> {
    return this.collection.cancel(taskId);
  }

  /** Rebuilds one failed/completed step without touching its siblings. */
  rerunStep(taskId: string, stepId: string): ResearchTaskStep {
    return this.collection.rerunStep(taskId, stepId);
  }

  get(taskId: string): ResearchTask | undefined {
    return this.tasks.getTask(taskId);
  }

  /**
   * Renames a task. Returns `undefined` when the task does not exist so the IPC
   * layer can map the miss to `INVALID_INPUT`.
   */
  update(taskId: string, name: string): ResearchTask | undefined {
    const trimmed = name.trim();
    if (trimmed.length === 0 || this.tasks.getTask(taskId) === undefined) {
      return undefined;
    }
    this.tasks.updateTask(taskId, { name: trimmed });
    return this.tasks.getTask(taskId);
  }

  /**
   * Deletes a task and cascades its steps and report records atomically.
   * Returns `false` when the task was already gone.
   */
  delete(taskId: string): boolean {
    return this.repository.deleteTask(taskId);
  }

  status(taskId: string): ResearchTask | undefined {
    return this.collection.status(taskId);
  }

  steps(taskId: string): ResearchTaskStep[] {
    return this.tasks.listSteps(taskId);
  }

  list(input: ResearchListInput = {}): ResearchTask[] {
    const limit = input.limit ?? 50;
    const offset = input.offset ?? 0;

    // The repository does not expose a status-filtered query, so fetch the
    // local history and filter *before* paginating. Filtering after slicing
    // produced short/empty pages whenever many tasks shared other statuses.
    const rows = this.repository.listTasks(100_000);
    const filtered =
      input.status === undefined ? rows : rows.filter((task) => task.status === input.status);
    return filtered.slice(offset, offset + limit);
  }
}
