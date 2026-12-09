import type { ResearchTask, ResearchTaskStep, TaskStatus } from '@product-scout/contracts';
import {
  type DatabaseClient,
  ResearchRepository,
  researchTaskSteps,
  researchTasks,
} from '@product-scout/database';
import { and, asc, eq, inArray } from 'drizzle-orm';

import { transition } from '../state-machine.ts';
import type {
  CreateStepInput,
  CreateTaskInput,
  RecoverTaskResult,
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

  createTaskWithSteps(input: CreateTaskInput, steps: CreateStepInput[]): ResearchTask {
    return this.repository.createTaskWithSteps(
      {
        id: input.id,
        name: input.name,
        input: input.input,
        status: input.status,
        platforms: input.platforms,
        progress: input.progress,
        startedAt: input.startedAt,
        completedAt: input.completedAt,
        createdAt: input.createdAt,
      },
      steps.map((step) => ({
        id: step.id,
        taskId: step.taskId,
        name: step.name,
        status: step.status,
        input: step.input,
        output: step.output,
        startedAt: step.startedAt,
        completedAt: step.completedAt,
        error: step.error,
        retryCount: step.retryCount,
        createdAt: step.createdAt,
      })),
    );
  }

  getTask(id: string): ResearchTask | undefined {
    return this.repository.findTask(id);
  }

  updateTask(id: string, patch: UpdateTaskInput): void {
    if (patch.status !== undefined) {
      const current = this.repository.findTask(id);
      if (current !== undefined) {
        transition(current.status, patch.status);
      }
    }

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
    if (patch.status !== undefined) {
      const current = this.repository.findStep(id);
      if (current !== undefined) {
        transition(current.status, patch.status);
      }
    }

    this.repository.updateStep(id, patch);
  }

  listSteps(taskId: string): ResearchTaskStep[] {
    return this.repository.listSteps(taskId);
  }

  claimNextStep(taskId?: string): ResearchTaskStep | undefined {
    const claimedId = this.db.transaction((tx) => {
      const conditions = [
        eq(researchTaskSteps.status, 'pending'),
        inArray(researchTasks.status, NON_TERMINAL_STATUSES),
      ];
      if (taskId !== undefined) {
        conditions.push(eq(researchTaskSteps.taskId, taskId));
      }

      const candidate = tx
        .select({ id: researchTaskSteps.id })
        .from(researchTaskSteps)
        .innerJoin(researchTasks, eq(researchTaskSteps.taskId, researchTasks.id))
        .where(and(...conditions))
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

  listRunnableTasks(limit = 100, offset = 0): ResearchTask[] {
    const rows = this.db
      .select({ id: researchTasks.id })
      .from(researchTasks)
      .where(inArray(researchTasks.status, NON_TERMINAL_STATUSES))
      .orderBy(asc(researchTasks.createdAt), asc(researchTasks.id))
      .limit(toNonNegativeInteger(limit, 100))
      .offset(toNonNegativeInteger(offset, 0))
      .all();

    return rows
      .map((row) => this.repository.findTask(row.id))
      .filter((task): task is ResearchTask => task !== undefined);
  }

  recoverTask(taskId: string): RecoverTaskResult {
    return this.db.transaction((tx) => {
      const task = tx
        .select({ status: researchTasks.status })
        .from(researchTasks)
        .where(eq(researchTasks.id, taskId))
        .get();

      if (task === undefined) {
        return { paused: false, requeuedStepIds: [] };
      }

      // Requeue first, then pause, inside the same transaction. A crash rolls
      // both writes back instead of leaving a paused task with running steps.
      const requeued = tx
        .update(researchTaskSteps)
        .set({ status: 'pending' })
        .where(and(eq(researchTaskSteps.taskId, taskId), eq(researchTaskSteps.status, 'running')))
        .returning({ id: researchTaskSteps.id })
        .all();

      let paused = false;
      if (task.status === 'running') {
        transition(task.status, 'paused');
        tx.update(researchTasks)
          .set({ status: 'paused' })
          .where(eq(researchTasks.id, taskId))
          .run();
        paused = true;
      }

      return {
        paused,
        requeuedStepIds: requeued.map((row) => row.id),
      };
    });
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function toNonNegativeInteger(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(0, Math.floor(value));
}
