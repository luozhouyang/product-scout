import { CollectTaskPayloadSchema, type MessageEnvelope } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { EventRouter } from '../messaging/event-router';
import {
  broadcastState,
  onInternalRequest,
  type ExtensionState,
  type InternalRequest,
  type InternalResponse,
} from '../messaging/internal';
import {
  NATIVE_HOST_NAME,
  NativeClient,
  type NativeClientStatus,
} from '../messaging/native-client';
import { OutboundMessenger } from '../messaging/outbound';
import { CheckpointStore } from '../storage/checkpoint-store';
import type { TaskRecord } from '../storage/db';
import { ResultStore, type IngestResult, type ResultInput } from '../storage/result-store';
import { TaskStore } from '../storage/task-store';
import {
  TaskDispatcher,
  taskCompletedEnvelope,
  type ExtractPageInput,
  type ExtractPageResult,
} from '../task-engine/dispatcher';
import { recoverInterruptedTasks } from '../task-engine/recovery';
import { Scheduler } from '../task-engine/scheduler';
import { TabManager } from '../task-engine/tab-manager';

/** Content-script message that asks the page runtime for one extraction pass. */
export const COLLECT_PAGE_MESSAGE = 'pi.collect';

const TERMINAL_TASK_STATUSES: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);

/**
 * Background service worker.
 *
 * MV3 can stop this context at any time, so the runtime is rebuilt on every
 * start from IndexedDB; nothing is cached in module memory across wakeups.
 */
class ExtensionRuntime {
  private store!: TaskStore;
  private results!: ResultStore;
  private checkpoints!: CheckpointStore;
  private dispatcher!: TaskDispatcher;
  private scheduler!: Scheduler;
  private tabs!: TabManager;
  private nativeClient: NativeClient | null = null;
  private messenger: OutboundMessenger | null = null;
  private readonly router = new EventRouter();
  private readonly announcedTasks = new Set<string>();
  private readonly announcedTerminal = new Set<string>();
  private activeTabId: number | null = null;
  private connection: NativeClientStatus = { status: 'disconnected' };
  private started: Promise<void> | null = null;
  private initialized = false;

  /** Idempotent bootstrap shared by messages, alarms and startup. */
  start(): Promise<void> {
    if (this.started === null) {
      this.started = this.bootstrap().catch((error: unknown) => {
        // A failed bootstrap must be retried by the next message/wakeup
        // instead of being cached as a permanently rejected promise.
        this.started = null;
        throw error;
      });
    }
    return this.started;
  }

  async handleRequest(request: InternalRequest): Promise<InternalResponse> {
    try {
      await this.start();

      switch (request.action) {
        case 'state.request':
          return { ok: true, state: await this.snapshot() };
        case 'task.pause':
          // The active runner observes the paused state at the next page
          // boundary and releases the scheduler slot itself, so no second task
          // can start while this page is still being persisted.
          await this.dispatcher.pause(request.taskId);
          return { ok: true, state: await this.snapshot() };
        case 'task.resume':
          await this.dispatcher.resume(request.taskId, { execute: false });
          await this.scheduler.kick();
          return { ok: true, state: await this.snapshot() };
        case 'task.cancel':
          await this.dispatcher.cancel(request.taskId);
          await this.closeActiveTab();
          return { ok: true, state: await this.snapshot() };
        case 'native.reconnect':
          await this.reconnect();
          await this.scheduler.kick();
          return { ok: true, state: await this.snapshot() };
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async bootstrap(): Promise<void> {
    this.store = await TaskStore.open();
    this.results = await ResultStore.open();
    this.checkpoints = await CheckpointStore.open();

    this.tabs = new TabManager();
    const restoredTabs = await this.tabs.restore();
    // A worker restart has no task-to-tab mapping, so orphaned collection tabs
    // are closed. Recovered tasks open a fresh tab from their checkpoint.
    for (const tabId of restoredTabs) {
      await this.tabs.closeTaskTab(tabId);
    }

    this.dispatcher = new TaskDispatcher({
      store: this.store,
      results: this.results,
      checkpoints: this.checkpoints,
      extract: (input) => this.extractPage(input),
      maxPages: 10,
      onChange: (task) => {
        this.publishTaskChange(task);
        void this.publish();
      },
      onResult: (outcome) => {
        // Results are persisted before this callback runs; the native client
        // queues while disconnected and replays on reconnect. Progress is
        // emitted by `recordProgress` right after the chunk is committed.
        this.messenger?.collectResult(outcome.record);
      },
    });

    this.scheduler = new Scheduler({
      store: this.store,
      maxTabs: 1,
      startTask: (task) => {
        this.startTask(task);
      },
      onRecovery: async () => {
        // An active runner owns its checkpoint; recovering it would only
        // rewrite the status it is already driving.
        if (this.scheduler.idle) {
          await recoverInterruptedTasks({ store: this.store, checkpoints: this.checkpoints });
        }
        await this.publish();
      },
      onNativeReconnect: async () => {
        if (this.nativeClient === null || !this.nativeClient.connected) {
          await this.reconnect();
        }
      },
    });
    this.scheduler.registerAlarms();
    this.scheduler.attach();

    this.router.subscribe('dispatcher', (envelope) => {
      void this.handleHostMessage(envelope);
    });
    this.router.subscribe('popup', () => {
      void this.publish();
    });
    this.router.subscribe('overlay', (envelope) => {
      void this.forwardToOverlay(envelope);
    });

    await recoverInterruptedTasks({ store: this.store, checkpoints: this.checkpoints });

    this.bindNative();
    await this.nativeClient?.connect();

    this.initialized = true;
    await this.publish();

    // Recovered tasks are `accepted`; start the oldest immediately instead of
    // waiting for the next one-minute recovery alarm.
    void this.scheduler.kick();
  }

  private bindNative(): void {
    this.nativeClient?.disconnect();
    const client = new NativeClient({ hostName: NATIVE_HOST_NAME });
    this.nativeClient = client;
    this.messenger = new OutboundMessenger(client);

    client.onStatus((status) => {
      this.connection = status;
      void this.publish();
    });
    client.onEnvelope((envelope) => {
      this.router.dispatch(envelope);
    });
  }

  private async reconnect(): Promise<void> {
    this.bindNative();
    await this.nativeClient?.connect();
    await this.publish();
    await this.replayPersistedResults();
  }

  /**
   * Re-emits persisted chunks that may have been written just before a worker
   * crash or disconnect. The desktop de-duplicates by `(taskId, pageIndex,
   * chunkIndex)`, so replaying is safe; the native client queues until ready.
   */
  private async replayPersistedResults(): Promise<void> {
    if (this.messenger === null) {
      return;
    }

    for (const task of await this.store.list()) {
      if (task.status === 'cancelled') {
        continue;
      }
      for (const result of await this.results.listByTask(task.taskId)) {
        this.messenger.collectResult(result);
      }
    }
  }

  private publishTaskChange(task: TaskRecord): void {
    if (task.status === 'accepted') {
      // A terminal task re-accepted by `rerunStep` (or a paused task resumed)
      // must be announced again so a fresh gateway promise is acknowledged.
      this.announcedTerminal.delete(task.taskId);
      this.announcedTasks.delete(task.taskId);
    }

    if (task.status === 'completed' || task.status === 'failed') {
      this.announceTerminal(task, task.status);
      return;
    }

    if (this.messenger === null) {
      return;
    }

    // Announce a task once per worker lifetime; every other transition is a
    // progress event. `task.accepted` never depends on extraction.
    if (task.status === 'accepted' && !this.announcedTasks.has(task.taskId)) {
      this.announcedTasks.add(task.taskId);
      this.messenger.taskAccepted(task);
      return;
    }

    this.messenger.taskProgress(task);
  }

  /** Emits exactly one terminal envelope per completed/failed task pass. */
  private announceTerminal(task: TaskRecord, status: 'completed' | 'failed'): void {
    if (this.announcedTerminal.has(task.taskId)) {
      return;
    }
    this.announcedTerminal.add(task.taskId);

    if (status === 'completed') {
      this.nativeClient?.send(taskCompletedEnvelope(task));
      return;
    }

    this.messenger?.taskFailed(task, task.error ?? 'Collection failed');
  }

  /**
   * Starts one task in the background. The scheduler slot stays reserved until
   * the checkpointed runner finishes, so at most one collection tab is active.
   */
  private startTask(task: TaskRecord): void {
    void this.dispatcher
      .run(task.taskId)
      .catch(async (error: unknown) => {
        console.error(`[background] task ${task.taskId} failed outside the runner`, error);
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code ?? 'INTERNAL_ERROR')
            : 'INTERNAL_ERROR';
        await this.failTask(
          task.taskId,
          error instanceof Error ? error.message : String(error),
          code,
        );
      })
      .finally(async () => {
        const latest = await this.store.get(task.taskId);
        if (latest === undefined || TERMINAL_TASK_STATUSES.has(latest.status)) {
          await this.closeActiveTab();
        }
        await this.scheduler.release(task.taskId);
      });
  }

  /** Returns a ready, owned tab for one extraction pass. */
  private async ensureCollectionTab(url: string): Promise<number> {
    if (this.activeTabId !== null && this.tabs.ownsTab(this.activeTabId)) {
      const tabId = this.activeTabId;
      let currentUrl: string | undefined;
      try {
        const tab = (await browser.tabs.get(tabId)) as { url?: string };
        currentUrl = tab.url;
      } catch {
        currentUrl = undefined;
      }

      if (currentUrl !== undefined) {
        if (url.length > 0 && currentUrl !== url) {
          await browser.tabs.update(tabId, { url });
        }
        return tabId;
      }

      // The user closed the tab while the worker was suspended.
      this.activeTabId = null;
      this.scheduler.releaseTab();
    }

    if (!this.scheduler.reserveTab()) {
      throw new AppError(
        'INTERNAL_ERROR',
        `Collection tab limit (${this.scheduler.tabLimit}) reached`,
      );
    }

    try {
      const tabId = await this.tabs.openTaskTab(url);
      this.activeTabId = tabId;
      return tabId;
    } catch (error) {
      this.scheduler.releaseTab();
      throw error;
    }
  }

  /** Runs one page through the content script's extraction runtime. */
  private async extractPage(input: ExtractPageInput): Promise<ExtractPageResult> {
    const task = await this.store.get(input.taskId);
    if (task === undefined || task.status === 'paused' || task.status === 'cancelled') {
      throw new AppError('TASK_CANCELLED', 'Collection task stopped before the next page', {
        retryable: false,
      });
    }

    const tabId = await this.ensureCollectionTab(input.url);
    await this.tabs.focusTaskTab(tabId);
    await this.tabs.waitForContentReady(tabId);

    const response: unknown = await browser.tabs.sendMessage(tabId, {
      type: COLLECT_PAGE_MESSAGE,
      taskId: input.taskId,
      platform: input.platform,
      action: input.action,
      url: input.url,
      pageIndex: input.pageIndex,
      ...(input.checkpoint === undefined ? {} : { checkpoint: input.checkpoint }),
      ...(input.query === undefined ? {} : { query: input.query }),
      ...(input.maxItems === undefined ? {} : { maxItems: input.maxItems }),
    });

    return toPageResult(response, input);
  }

  /** Closes the task tab and returns its slot to the scheduler. */
  private async closeActiveTab(): Promise<void> {
    const tabId = this.activeTabId;
    if (tabId === null) {
      await this.tabs.closeAllTaskTabs();
      return;
    }

    this.activeTabId = null;
    this.scheduler.releaseTab();
    await this.tabs.closeTaskTab(tabId);
    await this.tabs.closeAllTaskTabs();
  }

  private async handleHostMessage(envelope: MessageEnvelope): Promise<void> {
    try {
      switch (envelope.type) {
        case 'collect.task': {
          const payload = CollectTaskPayloadSchema.safeParse(envelope.payload);
          if (!payload.success) {
            console.error('[background] dropped collect.task with an invalid payload');
            return;
          }
          await this.dispatcher.accept(payload.data);
          await this.scheduler.kick();
          break;
        }
        case 'collect.pause': {
          const taskId = readTaskId(envelope);
          if (taskId !== undefined) {
            await this.dispatcher.pause(taskId);
          }
          break;
        }
        case 'collect.resume': {
          const taskId = readTaskId(envelope);
          if (taskId !== undefined) {
            await this.dispatcher.resume(taskId, { execute: false });
            await this.scheduler.kick();
          }
          break;
        }
        case 'collect.cancel': {
          const taskId = readTaskId(envelope);
          if (taskId !== undefined) {
            await this.dispatcher.cancel(taskId);
            await this.closeActiveTab();
          }
          break;
        }
        case 'collect.result':
          // Results flow extension → desktop. Ingest is driven by the
          // collection runner (Task 2.x) through `ingestResult`, never by an
          // inbound host message.
          console.warn('[background] ignored inbound collect.result; results are outbound-only');
          return;
        default:
          return;
      }

      await this.publish();
    } catch (error) {
      console.error(`[background] failed to handle ${envelope.type}`, error);
      this.connection = {
        status: this.connection.status,
        lastError: error instanceof Error ? error.message : String(error),
      };
      await this.publish();
    }
  }

  /**
   * Idempotent ingestion entry point for the collection runner.
   *
   * Persists the chunk (deterministic id), recomputes task counters in the same
   * transaction, updates the checkpoint, and only then emits the result and
   * progress envelopes.
   */
  async ingestResult(input: ResultInput): Promise<IngestResult> {
    await this.start();
    const outcome = await this.results.ingest(input);

    if (input.pageIndex !== undefined || input.checkpoint !== undefined) {
      await this.checkpoints.save({
        taskId: input.taskId,
        updatedAt: new Date().toISOString(),
        url: input.pageUrl,
        ...(input.pageIndex === undefined ? {} : { pageIndex: input.pageIndex }),
        ...(input.checkpoint === undefined ? {} : { cursor: input.checkpoint }),
      });
    }

    this.messenger?.collectResult(outcome.record);
    if (outcome.task !== undefined) {
      this.messenger?.taskProgress(outcome.task);
    }
    await this.publish();
    return outcome;
  }

  /**
   * Terminal handoff for the collection runner (Tasks 2.3/2.4).
   *
   * Completion is persisted before the envelope is sent, and a repeated call
   * for an already-completed task is a no-op so retries cannot emit duplicates.
   */
  async completeTask(taskId: string): Promise<void> {
    await this.start();
    const outcome = await this.dispatcher.completeOnce(taskId);
    if (outcome === undefined || !outcome.changed) {
      return;
    }

    this.announceTerminal(outcome.task, 'completed');
    await this.publish();
  }

  /** Persists a failure and sends `task.failed` with the error code/message. */
  async failTask(taskId: string, error: string, errorCode?: string): Promise<void> {
    await this.start();
    const outcome = await this.dispatcher.failOnce(taskId, error, errorCode);
    if (outcome === undefined || !outcome.changed) {
      return;
    }

    this.announceTerminal(outcome.task, 'failed');
    await this.publish();
  }

  private async forwardToOverlay(envelope: MessageEnvelope): Promise<void> {
    for (const tabId of this.tabs.ownedTabIds()) {
      try {
        await browser.tabs.sendMessage(tabId, { type: 'pi.overlay', envelope });
      } catch {
        // The tab may have navigated away or been closed by the user.
      }
    }
  }

  private async snapshot(): Promise<ExtensionState> {
    const tasks = await this.store.list();
    tasks.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const activeTask =
      tasks.find((task) => task.status === 'running') ??
      tasks.find((task) => task.status === 'accepted') ??
      tasks.find((task) => task.status === 'paused') ??
      null;
    const lastFailed = tasks.find((task) => task.status === 'failed');
    const lastErrorCode =
      lastFailed === undefined
        ? (this.connection.lastErrorCode ?? null)
        : (lastFailed.errorCode ?? null);

    return {
      connection: this.connection.status,
      connectionError: this.connection.lastError ?? null,
      extensionId: browser.runtime.id,
      tasks,
      activeTask,
      resultCount: await this.results.count(),
      lastErrorCode,
    };
  }

  private async publish(): Promise<void> {
    if (!this.initialized) {
      return;
    }
    broadcastState(await this.snapshot());
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Converts the content script's extraction reply into the runner contract.
 *
 * The content runtime may return the adapter's `ExtractionResult` directly
 * (`{ data, warnings, sourceUrl }`) or wrap it as `{ result: ... }`; both are
 * accepted so the background stays independent of adapter internals.
 */
function toPageResult(value: unknown, input: ExtractPageInput): ExtractPageResult {
  const record = asRecord(value);
  const nested = asRecord(record?.['result']) ?? asRecord(record?.['extraction']) ?? record;
  if (nested === undefined) {
    throw new AppError(
      'EXTRACTION_FAILED',
      'The content script returned no extraction result for the page',
      { retryable: true, context: { pageIndex: input.pageIndex, url: input.url } },
    );
  }

  const records = Array.isArray(nested['records'])
    ? nested['records']
    : Array.isArray(nested['data'])
      ? nested['data']
      : undefined;
  if (records === undefined) {
    throw new AppError(
      'EXTRACTION_FAILED',
      'The content script extraction result did not include a records array',
      { retryable: true, context: { pageIndex: input.pageIndex, url: input.url } },
    );
  }

  const warnings = Array.isArray(nested['warnings'])
    ? nested['warnings'].filter((warning): warning is string => typeof warning === 'string')
    : [];
  const nextCheckpoint =
    typeof nested['nextCheckpoint'] === 'string' ? nested['nextCheckpoint'] : undefined;
  const nextUrl = typeof nested['nextUrl'] === 'string' ? nested['nextUrl'] : undefined;
  const pageUrl =
    typeof nested['sourceUrl'] === 'string'
      ? nested['sourceUrl']
      : typeof nested['pageUrl'] === 'string'
        ? nested['pageUrl']
        : input.url;
  const extractedAt = typeof nested['extractedAt'] === 'string' ? nested['extractedAt'] : undefined;
  const totalChunks = typeof nested['totalChunks'] === 'number' ? nested['totalChunks'] : undefined;
  const chunkIndex = typeof nested['chunkIndex'] === 'number' ? nested['chunkIndex'] : undefined;

  return {
    records,
    warnings,
    pageUrl,
    ...(nextCheckpoint === undefined ? {} : { nextCheckpoint }),
    ...(nextUrl === undefined ? {} : { nextUrl }),
    ...(extractedAt === undefined ? {} : { extractedAt }),
    ...(totalChunks === undefined ? {} : { totalChunks }),
    ...(chunkIndex === undefined ? {} : { chunkIndex }),
    ...(nested['done'] === true ? { done: true } : {}),
  };
}

function readTaskId(envelope: MessageEnvelope): string | undefined {
  const payload = envelope.payload;
  if (typeof payload === 'object' && payload !== null) {
    const taskId = (payload as Record<string, unknown>)['taskId'];
    if (typeof taskId === 'string' && taskId.length > 0) {
      return taskId;
    }
  }
  return envelope.correlationId;
}

export default defineBackground(() => {
  const runtime = new ExtensionRuntime();

  onInternalRequest((request) => runtime.handleRequest(request));

  void runtime.start().catch((error: unknown) => {
    console.error('[background] failed to start', error);
  });
});
