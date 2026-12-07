import type { ResearchTask, ResearchTaskStep, TaskStatus } from '@product-intelligence/contracts';
import {
  type DatabaseClient,
  ResearchRepository,
  researchTaskSteps,
  researchTasks,
} from '@product-intelligence/database';
import { and, asc, eq, inArray } from 'drizzle-orm';

import type {
  CreateStepInput,
  CreateTaskInput,
  TaskStore,
  UpdateStepInput,
  UpdateTaskInput,
} from './task-store.ts';

/** Statuses that are not terminal; recovery and scheduling may still touch them. */
const NON_TERMINAL_STATUSES: TaskStatus[] = ['pending', 'running', 'waiting_for_browser', 'paused'];

/**
 * SQLite-backed task store. The research repository already owns the
 * JSON.stringify/parse boundary, so callers only see contracts types.
 */
export class SqliteTaskStore implements TaskStore {
  private readonly repository: ResearchRepository;

  constructor(private readonly db: DatabaseClient) {
    this.repository = new ResearchRepository(db);
  }

  createTask(input: CreateTaskInput): ResearchTask {
    return this.repository.createTask({
      id: input.id,
      name: input.name,
      input: input.input,
      status: input.status,
      platforms: input.platforms,
      progress: input.progress,
      startedAt: input.startedAt,
      completedAt: input.completedAt,
      createdAt: input.createdAt,
    });
  }

  getTask(id: string): ResearchTask | undefined {
    return this.repository.findTask(id);
  }

  updateTask(id: string, patch: UpdateTaskInput): void {
    this.repository.updateTask(id, patch);
  }

  createStep(input: CreateStepInput): ResearchTaskStep {
    return this.repository.createStep({
      id: input.id,
      taskId: input.taskId,
      name: input.name,
      status: input.status,
      input: input.input,
      output: input.output,
      startedAt: input.startedAt,
      completedAt: input.completedAt,
      error: input.error,
      retryCount: input.retryCount,
      createdAt: input.createdAt,
    });
  }

  updateStep(id: string, patch: UpdateStepInput): void {
    this.repository.updateStep(id, patch);
  }

  listSteps(taskId: string): ResearchTaskStep[] {
    return this.repository.listSteps(taskId);
  }

  claimNextStep(taskId?: string): ResearchTaskStep | undefined {
    const claimedId = this.db.transaction((tx) => {
      const pending =
        taskId === undefined
          ? eq(researchTaskSteps.status, 'pending')
          : and(eq(researchTaskSteps.taskId, taskId), eq(researchTaskSteps.status, 'pending'));

      const candidate = tx
        .select({ id: researchTaskSteps.id })
        .from(researchTaskSteps)
        .where(pending)
        .orderBy(asc(researchTaskSteps.createdAt), asc(researchTaskSteps.id))
        .get();

      if (candidate === undefined) {
        return undefined;
      }

      // Conditional update: the row must still be pending inside this
      // transaction, so a claim can never hand out the same step twice.
      const claimed = tx
        .update(researchTaskSteps)
        .set({ status: 'running', startedAt: nowIso() })
        .where(and(eq(researchTaskSteps.id, candidate.id), eq(researchTaskSteps.status, 'pending')))
        .returning({ id: researchTaskSteps.id })
        .get();

      return claimed?.id;
    });

    return claimedId === undefined ? undefined : this.repository.findStep(claimedId);
  }

  listRunnableTasks(limit = 100): ResearchTask[] {
    const rows = this.db
      .select({ id: researchTasks.id })
      .from(researchTasks)
      .where(inArray(researchTasks.status, NON_TERMINAL_STATUSES))
      .orderBy(asc(researchTasks.createdAt), asc(researchTasks.id))
      .limit(Math.max(0, Math.floor(limit)))
      .all();

    return rows
      .map((row) => this.repository.findTask(row.id))
      .filter((task): task is ResearchTask => task !== undefined);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}
