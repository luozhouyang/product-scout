import type {
  CollectAction,
  CollectPlatform,
  CollectResultPayload,
  CollectionEvent,
  ResearchTask,
  ResearchTaskInput,
  ResearchTaskStep,
  TaskStatus,
} from '@product-intelligence/contracts';
import {
  CollectResultPayloadSchema,
  ResearchTaskInputSchema,
} from '@product-intelligence/contracts';
import {
  runDataPipeline,
  type AdapterListing,
  type PipelineDeps,
  type PipelineResult,
} from '@product-intelligence/data-engine';
import {
  CollectionChunkRepository,
  EvidenceRepository,
  ListingRepository,
  ObservationRepository,
  reviews,
  type DatabaseHandle,
} from '@product-intelligence/database';
import { AppError, newId } from '@product-intelligence/shared';
import { SqliteTaskStore, type TaskStore } from '@product-intelligence/task-engine';

import type { EventBus } from '../events/event-bus.ts';

/**
 * Collection task orchestration shared by the Electron main process and tests.
 *
 * The service owns the desktop half of the collection loop:
 *
 *   createTask (pending + steps) -> dispatch collect.task per platform
 *   extension task.accepted/progress/result/completed -> handleResult/complete
 *
 * Chunks are persisted to `collection_result_chunks` under the extension task
 * id (`<researchTaskId>::<platform>`) so the same page/chunk indexes from two
 * platforms can never collide. The original research task id is recovered from
 * the suffix for progress, completion and lookups.
 *
 * The raw payload is stored before normalization and marked processed only
 * after `runDataPipeline` succeeds. A replayed chunk is therefore a no-op, and
 * a crashed ingestion can be retried safely.
 */

export type CollectionServiceErrorCode = 'invalid_payload' | 'not_found';

export class CollectionServiceError extends Error {
  constructor(
    readonly code: CollectionServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CollectionServiceError';
  }
}

export interface CollectionTransportRequest {
  taskId?: string;
  platform: CollectPlatform;
  action: CollectAction;
  query?: string;
  url: string;
  maxItems?: number;
  checkpoint?: string;
}

export interface CollectionTransportResult {
  taskId: string;
  chunkCount: number;
}

/** Narrow interface implemented by the desktop `ExtensionGateway`. */
export interface CollectionTransport {
  sendTask(request: CollectionTransportRequest): Promise<CollectionTransportResult>;
}

export interface CollectionServiceOptions {
  database: DatabaseHandle;
  /** Defaults to a `SqliteTaskStore` over `database`. */
  taskStore?: TaskStore;
  events?: EventBus;
  /** Required for `start`/`resume`; `NOT_IMPLEMENTED` is reported otherwise. */
  transport?: CollectionTransport;
  /** Override for tests or a future pipeline implementation. */
  pipeline?: (
    raw: Parameters<typeof runDataPipeline>[0],
    deps: PipelineDeps,
  ) => Promise<PipelineResult>;
  now?: () => Date;
  createId?: () => string;
}

const EXTENSION_TASK_SEPARATOR = '::';
const COLLECT_STEP_PREFIX = 'collect_marketplace:';
const NORMALIZE_STEP = 'normalize';
const PERSIST_STEP = 'persist';

const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'completed',
  'partial',
  'failed',
  'cancelled',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const strings = value.filter((item): item is string => typeof item === 'string');
  return strings.length > 0 ? strings : undefined;
}

function sellerRef(value: unknown): { externalId: string; name?: string } | undefined {
  const record = asRecord(value);
  if (record === undefined || typeof record.externalId !== 'string') {
    return undefined;
  }
  return typeof record.name === 'string'
    ? { externalId: record.externalId, name: record.name }
    : { externalId: record.externalId };
}

function toAdapterListing(
  value: unknown,
  payload: CollectResultPayload,
): AdapterListing | undefined {
  const record = asRecord(value);
  if (record === undefined) {
    return undefined;
  }

  const url =
    typeof record.url === 'string' && record.url.length > 0 ? record.url : payload.pageUrl;
  const images = stringArray(record.images) ?? stringArray(record.imageUrls);
  const seller = sellerRef(record.seller);
  const attributes = asRecord(record.attributes);

  return {
    platform: payload.platform,
    externalId: typeof record.externalId === 'string' ? record.externalId : '',
    title: typeof record.title === 'string' ? record.title : '',
    url,
    ...(typeof record.description === 'string' ? { description: record.description } : {}),
    ...(typeof record.price === 'number' || typeof record.price === 'string'
      ? { price: record.price }
      : {}),
    ...(typeof record.currency === 'string' ? { currency: record.currency } : {}),
    ...(typeof record.rating === 'number' ? { rating: record.rating } : {}),
    ...(typeof record.reviewCount === 'number' ? { reviewCount: record.reviewCount } : {}),
    ...(typeof record.category === 'string' ? { category: record.category } : {}),
    ...(images === undefined ? {} : { images }),
    ...(seller === undefined ? {} : { seller }),
    ...(attributes === undefined ? {} : { attributes }),
    source: {
      sourceUrl: payload.pageUrl,
      collectedAt: payload.extractedAt,
      extractionMethod: 'extension',
    },
  };
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export function extensionTaskId(researchTaskId: string, platform: string): string {
  return `${researchTaskId}${EXTENSION_TASK_SEPARATOR}${platform}`;
}

export function researchTaskIdOf(taskId: string): string {
  const index = taskId.lastIndexOf(EXTENSION_TASK_SEPARATOR);
  return index > 0 ? taskId.slice(0, index) : taskId;
}

export function platformOfExtensionTask(taskId: string): string | undefined {
  const index = taskId.lastIndexOf(EXTENSION_TASK_SEPARATOR);
  return index > 0 && index + EXTENSION_TASK_SEPARATOR.length < taskId.length
    ? taskId.slice(index + EXTENSION_TASK_SEPARATOR.length)
    : undefined;
}

export function searchUrlFor(platform: string, goal: string): string {
  const query = encodeURIComponent(goal.trim());
  switch (platform.trim().toLowerCase()) {
    case 'etsy':
      return `https://www.etsy.com/search?q=${query}`;
    case 'temu':
      return `https://www.temu.com/search_result.html?search_key=${query}`;
    default:
      throw new AppError('CONNECTOR_UNSUPPORTED', `Unsupported collection platform: ${platform}`);
  }
}

export class CollectionService {
  private readonly database: DatabaseHandle;
  private readonly taskStore: TaskStore;
  private readonly bus: EventBus | undefined;
  private readonly transport: CollectionTransport | undefined;
  private readonly runPipeline: NonNullable<CollectionServiceOptions['pipeline']>;
  private readonly now: () => Date;
  private readonly createId: () => string;
  private readonly chunks: CollectionChunkRepository;
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly inFlightChunks = new Map<string, Promise<void>>();

  constructor(options: CollectionServiceOptions) {
    this.database = options.database;
    this.taskStore = options.taskStore ?? new SqliteTaskStore(options.database.db);
    this.bus = options.events;
    this.transport = options.transport;
    this.runPipeline = options.pipeline ?? runDataPipeline;
    this.now = options.now ?? (() => new Date());
    this.createId = options.createId ?? newId;
    this.chunks = new CollectionChunkRepository(options.database.db);
  }

  get events(): EventBus | undefined {
    return this.bus;
  }

  async createTask(input: ResearchTaskInput): Promise<ResearchTask> {
    const parsed = ResearchTaskInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new AppError('INVALID_INPUT', `invalid research task input: ${parsed.error.message}`);
    }

    const platforms = [...new Set(parsed.data.platforms.map((platform) => platform.trim()))].filter(
      (platform) => platform.length > 0,
    );
    if (platforms.length === 0) {
      throw new AppError('INVALID_INPUT', 'a research task needs at least one platform');
    }

    const taskId = this.createId();
    const createdAt = this.timestamp();
    const task = this.taskStore.createTask({
      id: taskId,
      name: parsed.data.goal,
      status: 'pending',
      input: { ...parsed.data, platforms },
      platforms,
      progress: 0,
      createdAt,
    });

    for (const platform of platforms) {
      this.taskStore.createStep({
        id: this.createId(),
        taskId,
        name: `${COLLECT_STEP_PREFIX}${platform}`,
        status: 'pending',
        input: { platform, goal: parsed.data.goal },
        createdAt,
      });
    }
    for (const name of [NORMALIZE_STEP, PERSIST_STEP]) {
      this.taskStore.createStep({
        id: this.createId(),
        taskId,
        name,
        status: 'pending',
        createdAt,
      });
    }

    this.emitTaskUpdated(task);
    return task;
  }

  /**
   * Marks the task running and starts dispatching its collection steps.
   *
   * The method returns as soon as the task is persisted; collection continues
   * in the background. `whenIdle(taskId)` can be awaited by tests or shutdown
   * code that needs to know the dispatch loop has settled.
   */
  async start(taskId: string): Promise<ResearchTask> {
    if (this.transport === undefined) {
      throw new AppError(
        'NOT_IMPLEMENTED',
        'Collection transport is not configured; connect the native messaging gateway',
      );
    }

    const task = this.requireTask(taskId);
    if (TERMINAL_STATUSES.has(task.status)) {
      throw new AppError('INVALID_INPUT', `cannot start a ${task.status} research task`);
    }

    const startedAt = task.startedAt ?? this.timestamp();
    const updated =
      task.status === 'running' ? task : this.updateTask(taskId, { status: 'running', startedAt });

    this.emitTaskUpdated(updated);
    this.emitProgress(taskId, 0, 'Collecting marketplace pages');

    const existing = this.inFlight.get(taskId);
    if (existing === undefined) {
      const run = this.dispatch(taskId)
        .catch((error: unknown) => {
          // Dispatch already converts failures into task state; this is a last
          // resort for a closed database during shutdown.
          console.error('[collection] dispatch failed outside task persistence', error);
        })
        .finally(() => {
          this.inFlight.delete(taskId);
        });
      this.inFlight.set(taskId, run);
    }

    return updated;
  }

  /** Resolves when the background dispatch loop for a task has settled. */
  async whenIdle(taskId: string): Promise<void> {
    await this.inFlight.get(taskId);
  }

  /** Waits for every dispatch loop; used before closing the database. */
  async whenAllIdle(): Promise<void> {
    await Promise.allSettled([...this.inFlight.values()]);
  }

  async pause(taskId: string): Promise<ResearchTask> {
    const task = this.requireTask(taskId);
    if (task.status === 'paused') {
      return task;
    }
    if (task.status !== 'running' && task.status !== 'waiting_for_browser') {
      throw new AppError(
        'INVALID_INPUT',
        `cannot pause a task in status ${task.status}; cancel a queued task instead`,
      );
    }

    const paused = this.updateTask(taskId, { status: 'paused' });
    this.emitTaskUpdated(paused);
    this.emitProgress(taskId, paused.progress, 'Collection paused');
    return paused;
  }

  async resume(taskId: string): Promise<ResearchTask> {
    const task = this.requireTask(taskId);
    if (task.status === 'running') {
      return task;
    }
    if (task.status !== 'paused') {
      throw new AppError('INVALID_INPUT', `cannot resume a task in status ${task.status}`);
    }

    return this.start(taskId);
  }

  async cancel(taskId: string): Promise<ResearchTask> {
    const task = this.requireTask(taskId);
    if (TERMINAL_STATUSES.has(task.status)) {
      return task;
    }

    const cancelled = this.updateTask(taskId, {
      status: 'cancelled',
      completedAt: this.timestamp(),
    });
    for (const step of this.taskStore.listSteps(taskId)) {
      if (!TERMINAL_STATUSES.has(step.status)) {
        this.taskStore.updateStep(step.id, {
          status: 'cancelled',
          completedAt: this.timestamp(),
        });
      }
    }

    this.emitTaskUpdated(cancelled);
    this.emitProgress(taskId, cancelled.progress, 'Collection cancelled');
    return cancelled;
  }

  status(taskId: string): ResearchTask | undefined {
    return this.taskStore.getTask(taskId);
  }

  steps(taskId: string): ResearchTaskStep[] {
    return this.taskStore.listSteps(taskId);
  }

  /**
   * Persists one extension result chunk and normalizes it through the data
   * pipeline. The `(taskId, pageIndex, chunkIndex)` unique index makes replays
   * no-ops across process restarts.
   */
  async handleResult(payload: CollectResultPayload): Promise<void> {
    const parsed = CollectResultPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new CollectionServiceError(
        'invalid_payload',
        `invalid collect result payload: ${parsed.error.message}`,
      );
    }

    const result = parsed.data;
    const pageIndex = result.pageIndex ?? 0;
    const chunkIndex = result.chunkIndex ?? 0;
    const extensionTask = result.taskId;
    const chunkKey = `${extensionTask}:${pageIndex}:${chunkIndex}`;

    if (this.chunks.isProcessed(extensionTask, pageIndex, chunkIndex)) {
      return;
    }

    const pending = this.inFlightChunks.get(chunkKey);
    if (pending !== undefined) {
      await pending;
      return;
    }

    const run = this.ingestResult(result);
    this.inFlightChunks.set(chunkKey, run);
    try {
      await run;
    } finally {
      this.inFlightChunks.delete(chunkKey);
    }
  }

  private async ingestResult(result: CollectResultPayload): Promise<void> {
    const pageIndex = result.pageIndex ?? 0;
    const chunkIndex = result.chunkIndex ?? 0;
    const extensionTask = result.taskId;
    const researchTaskId = researchTaskIdOf(extensionTask);

    const saved = this.chunks.save({
      id: newId(),
      taskId: extensionTask,
      pageIndex,
      chunkIndex,
      payload: result,
    });

    if (saved.record.processedAt !== undefined) {
      return;
    }

    const items = result.records
      .map((record) => toAdapterListing(record, result))
      .filter((listing): listing is AdapterListing => listing !== undefined);

    await this.runPipeline(
      {
        items,
        chunkId: `${extensionTask}:${pageIndex}:${chunkIndex}`,
        sourceId: result.platform,
        collectedAt: result.extractedAt,
      },
      this.pipelineDependencies(result.platform, result.extractedAt),
    );

    this.chunks.markProcessed(extensionTask, pageIndex, chunkIndex, result.extractedAt);

    const task = this.ensureRunning(researchTaskId);
    if (task === undefined) {
      return;
    }

    const progress = this.progressFor(task, result);
    const updated = this.updateTask(researchTaskId, { progress });
    this.emitTaskUpdated(updated);
    this.emitProgress(researchTaskId, progress, `Collected ${items.length} records`);
  }

  /** Handles a `task.completed` event from the extension. */
  handleCompleted(extensionTask: string): void {
    const researchTaskId = researchTaskIdOf(extensionTask);
    const platform = platformOfExtensionTask(extensionTask) ?? 'unknown';
    const task = this.ensureRunning(researchTaskId);
    if (task === undefined) {
      return;
    }

    const step = this.taskStore
      .listSteps(researchTaskId)
      .find((candidate) => candidate.name === `${COLLECT_STEP_PREFIX}${platform}`);
    if (step !== undefined && !TERMINAL_STATUSES.has(step.status)) {
      this.markStepRunning(step);
      this.taskStore.updateStep(step.id, {
        status: 'completed',
        completedAt: this.timestamp(),
      });
    }

    this.finalizeIfCollected(researchTaskId);
  }

  /** Handles a `task.failed` event from the extension. */
  handleFailed(extensionTask: string, error: string): void {
    const researchTaskId = researchTaskIdOf(extensionTask);
    const platform = platformOfExtensionTask(extensionTask) ?? 'unknown';
    const task = this.ensureRunning(researchTaskId);
    if (task === undefined) {
      return;
    }

    const step = this.taskStore
      .listSteps(researchTaskId)
      .find((candidate) => candidate.name === `${COLLECT_STEP_PREFIX}${platform}`);
    if (step !== undefined && !TERMINAL_STATUSES.has(step.status)) {
      this.markStepRunning(step);
      this.taskStore.updateStep(step.id, {
        status: 'failed',
        error,
        completedAt: this.timestamp(),
      });
    }

    const failed = this.updateTask(researchTaskId, {
      status: 'failed',
      completedAt: this.timestamp(),
    });
    this.emitTaskUpdated(failed);
    this.emitProgress(researchTaskId, failed.progress, error);
  }

  /**
   * Number of raw chunks stored for one research task, including every
   * platform-scoped extension id. Used by tests and diagnostics.
   */
  getStoredResultCount(taskId: string): number {
    const row = this.database.sqlite
      .prepare(
        `SELECT COUNT(*) AS count
           FROM collection_result_chunks
          WHERE task_id = ? OR task_id LIKE ? ESCAPE '\\'`,
      )
      .get(taskId, `${escapeLike(taskId)}${EXTENSION_TASK_SEPARATOR}%`) as
      | { count: number }
      | undefined;
    return row?.count ?? 0;
  }

  private async dispatch(taskId: string): Promise<void> {
    const transport = this.transport;
    if (transport === undefined) {
      return;
    }

    try {
      const initial = this.taskStore.getTask(taskId);
      if (initial === undefined || TERMINAL_STATUSES.has(initial.status)) {
        return;
      }

      const collectSteps = this.taskStore
        .listSteps(taskId)
        .filter((step) => step.name.startsWith(COLLECT_STEP_PREFIX));

      for (const step of collectSteps) {
        const task = this.taskStore.getTask(taskId);
        if (task === undefined || TERMINAL_STATUSES.has(task.status)) {
          return;
        }
        if (task.status === 'paused') {
          return;
        }

        const platform = step.name.slice(COLLECT_STEP_PREFIX.length);
        const current = this.taskStore
          .listSteps(taskId)
          .find((candidate) => candidate.id === step.id);
        if (current === undefined || TERMINAL_STATUSES.has(current.status)) {
          continue;
        }
        if (current.status === 'pending') {
          this.taskStore.updateStep(current.id, {
            status: 'running',
            startedAt: this.timestamp(),
          });
        }

        try {
          await transport.sendTask({
            taskId: extensionTaskId(taskId, platform),
            platform: platform as CollectPlatform,
            action: 'search',
            query: task.input.goal,
            url: searchUrlFor(platform, task.input.goal),
          });
        } catch (error) {
          this.failStep(taskId, current.id, error);
          return;
        }

        const latestStep = this.taskStore
          .listSteps(taskId)
          .find((candidate) => candidate.id === current.id);
        if (latestStep !== undefined && !TERMINAL_STATUSES.has(latestStep.status)) {
          this.taskStore.updateStep(current.id, {
            status: 'completed',
            completedAt: this.timestamp(),
          });
        }
        this.finalizeIfCollected(taskId);
      }
    } catch (error) {
      // Dispatch errors are task failures, not worker crashes.
      try {
        this.failTask(taskId, error);
      } catch (persistError) {
        console.error('[collection] failed to record task failure', persistError);
      }
    }
  }

  private failStep(taskId: string, stepId: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const task = this.taskStore.getTask(taskId);
    if (task === undefined || TERMINAL_STATUSES.has(task.status)) {
      return;
    }

    const step = this.taskStore.listSteps(taskId).find((candidate) => candidate.id === stepId);
    if (step !== undefined && !TERMINAL_STATUSES.has(step.status)) {
      this.taskStore.updateStep(stepId, {
        status: 'failed',
        error: message,
        completedAt: this.timestamp(),
      });
    }

    this.failTask(taskId, error);
  }

  private failTask(taskId: string, error: unknown): void {
    const task = this.taskStore.getTask(taskId);
    if (task === undefined || TERMINAL_STATUSES.has(task.status)) {
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    const failed = this.updateTask(taskId, {
      status: 'failed',
      completedAt: this.timestamp(),
    });
    this.emitTaskUpdated(failed);
    this.emitProgress(taskId, failed.progress, message);
  }

  /** Completes normalize/persist and the task once every platform collected. */
  private finalizeIfCollected(taskId: string): void {
    const task = this.ensureRunning(taskId);
    if (task === undefined) {
      return;
    }
    if (task.status === 'paused') {
      return;
    }

    const steps = this.taskStore.listSteps(taskId);
    const collectSteps = steps.filter((step) => step.name.startsWith(COLLECT_STEP_PREFIX));
    const allCollected =
      collectSteps.length > 0 && collectSteps.every((step) => step.status === 'completed');
    if (!allCollected) {
      return;
    }

    // Raw persistence and normalization already happened per chunk in
    // `handleResult`; marking these steps here reflects that work honestly.
    for (const name of [NORMALIZE_STEP, PERSIST_STEP]) {
      const step = steps.find((candidate) => candidate.name === name);
      if (step === undefined || TERMINAL_STATUSES.has(step.status)) {
        continue;
      }
      if (step.status === 'pending') {
        this.taskStore.updateStep(step.id, { status: 'running', startedAt: this.timestamp() });
      }
      this.taskStore.updateStep(step.id, {
        status: 'completed',
        completedAt: this.timestamp(),
      });
    }

    const completed = this.updateTask(taskId, {
      status: 'completed',
      progress: 1,
      completedAt: this.timestamp(),
    });
    this.emitTaskUpdated(completed);
    this.emitProgress(taskId, 1, 'Collection completed');
  }

  private progressFor(task: ResearchTask, result: CollectResultPayload): number {
    const steps = this.taskStore.listSteps(task.id);
    if (steps.length === 0) {
      return task.progress;
    }

    const completed = steps.filter((step) => step.status === 'completed').length;
    const platform = platformOfExtensionTask(result.taskId) ?? result.platform;
    const active = steps.find((step) => step.name === `${COLLECT_STEP_PREFIX}${platform}`);

    let partial = 0;
    if (active !== undefined && active.status === 'running') {
      const stored = this.getStoredResultCountOfExtensionTask(result.taskId);
      const total = result.totalChunks;
      partial = total === undefined || total <= 0 ? 0.5 : Math.min(1, stored / Math.max(total, 1));
    }

    const progress = (completed + partial) / steps.length;
    return Math.min(0.99, Math.round(progress * 100) / 100);
  }

  private getStoredResultCountOfExtensionTask(extensionTask: string): number {
    const row = this.database.sqlite
      .prepare('SELECT COUNT(*) AS count FROM collection_result_chunks WHERE task_id = ?')
      .get(extensionTask) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  private pipelineDependencies(sourceId: string, now: string): PipelineDeps {
    const db = this.database.db;
    const listings = new ListingRepository(db);
    const observations = new ObservationRepository(db);
    const evidence = new EvidenceRepository(db);

    return {
      listings: {
        upsert: (input) => listings.upsert(input),
        findByPlatformExternalId: (platform, externalId) =>
          listings.findByPlatformExternalId(platform, externalId),
      },
      observations: {
        insert: (input) => observations.insertOrIgnore(input),
      },
      evidence: {
        insertMany: (inputs) => evidence.insertMany(inputs),
      },
      reviews: {
        insertMany: (inputs) => {
          if (inputs.length === 0) {
            return;
          }
          db.insert(reviews)
            .values(
              inputs.map((input) => ({
                id: input.id,
                listingId: input.listingId,
                externalId: input.externalId,
                rating: input.rating,
                content: input.content,
                language: input.language ?? null,
                country: input.country ?? null,
                createdAt: input.createdAt,
                collectedAt: input.collectedAt,
                evidenceId: null,
              })),
            )
            .onConflictDoNothing()
            .run();
        },
      },
      sourceId,
      sourceType: 'marketplace',
      now,
    };
  }

  private updateTask(taskId: string, patch: Parameters<TaskStore['updateTask']>[1]): ResearchTask {
    this.taskStore.updateTask(taskId, patch);
    const task = this.taskStore.getTask(taskId);
    if (task === undefined) {
      throw new CollectionServiceError('not_found', `research task not found: ${taskId}`);
    }
    return task;
  }

  /**
   * A result/completion can arrive for a task that was persisted as `pending`
   * (for example after the desktop restarted while the extension kept running),
   * so promote it to `running` before applying a terminal transition.
   * Terminal and paused tasks are returned unchanged.
   */
  private ensureRunning(taskId: string): ResearchTask | undefined {
    const task = this.taskStore.getTask(taskId);
    if (task === undefined || TERMINAL_STATUSES.has(task.status)) {
      return undefined;
    }
    if (task.status !== 'pending' && task.status !== 'waiting_for_browser') {
      return task;
    }

    const updated = this.updateTask(taskId, {
      status: 'running',
      startedAt: task.startedAt ?? this.timestamp(),
    });
    this.emitTaskUpdated(updated);
    return updated;
  }

  private markStepRunning(step: ResearchTaskStep): void {
    if (step.status === 'pending') {
      this.taskStore.updateStep(step.id, {
        status: 'running',
        startedAt: this.timestamp(),
      });
    }
  }

  private requireTask(taskId: string): ResearchTask {
    const task = this.taskStore.getTask(taskId);
    if (task === undefined) {
      throw new AppError('INVALID_INPUT', `research task not found: ${taskId}`);
    }
    return task;
  }

  private emitTaskUpdated(task: ResearchTask): void {
    this.bus?.emit('research.task.updated', task);
  }

  private emitProgress(taskId: string, progress: number, message: string): void {
    const task = this.taskStore.getTask(taskId);
    this.bus?.emit('research.task.progress', {
      taskId,
      status: task?.status ?? 'running',
      progress,
      message,
    });
  }

  private timestamp(): string {
    return this.now().toISOString();
  }
}

/** Re-exported so the desktop bridge can type its event switch narrowly. */
export type { CollectionEvent };
