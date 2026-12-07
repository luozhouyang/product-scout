import { CollectTaskPayloadSchema, type MessageEnvelope } from '@product-intelligence/contracts';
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
import { TaskDispatcher, taskCompletedEnvelope } from '../task-engine/dispatcher';
import { recoverInterruptedTasks } from '../task-engine/recovery';
import { Scheduler } from '../task-engine/scheduler';
import { TabManager } from '../task-engine/tab-manager';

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
          await this.dispatcher.pause(request.taskId);
          if (this.scheduler.activeTask === request.taskId) {
            await this.scheduler.release(request.taskId);
          }
          return { ok: true, state: await this.snapshot() };
        case 'task.resume':
          await this.dispatcher.resume(request.taskId);
          await this.scheduler.kick();
          return { ok: true, state: await this.snapshot() };
        case 'task.cancel':
          await this.dispatcher.cancel(request.taskId);
          await this.scheduler.release(request.taskId);
          await this.tabs.closeAllTaskTabs();
          return { ok: true, state: await this.snapshot() };
        case 'native.reconnect':
          await this.reconnect();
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
    await this.tabs.restore();

    this.dispatcher = new TaskDispatcher({
      store: this.store,
      onChange: (task) => {
        this.publishTaskChange(task);
        void this.publish();
      },
    });

    this.scheduler = new Scheduler({
      store: this.store,
      onRecovery: async () => {
        await recoverInterruptedTasks({ store: this.store, checkpoints: this.checkpoints });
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
  }

  private publishTaskChange(task: TaskRecord): void {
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
            if (this.scheduler.activeTask === taskId) {
              await this.scheduler.release(taskId);
            }
          }
          break;
        }
        case 'collect.resume': {
          const taskId = readTaskId(envelope);
          if (taskId !== undefined) {
            await this.dispatcher.resume(taskId);
            await this.scheduler.kick();
          }
          break;
        }
        case 'collect.cancel': {
          const taskId = readTaskId(envelope);
          if (taskId !== undefined) {
            await this.dispatcher.cancel(taskId);
            await this.scheduler.release(taskId);
            await this.tabs.closeAllTaskTabs();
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
    const current = await this.dispatcher.get(taskId);
    if (current === undefined || current.status === 'completed') {
      return;
    }

    const task = await this.dispatcher.complete(taskId);
    if (task === undefined || task.status !== 'completed') {
      return;
    }

    this.nativeClient?.send(taskCompletedEnvelope(task));
    await this.publish();
  }

  /** Persists a failure and sends `task.failed` with the error code/message. */
  async failTask(taskId: string, error: string): Promise<void> {
    await this.start();
    const current = await this.dispatcher.get(taskId);
    if (
      current === undefined ||
      current.status === 'completed' ||
      current.status === 'failed' ||
      current.status === 'cancelled'
    ) {
      return;
    }

    const task = await this.dispatcher.fail(taskId, error);
    if (task === undefined || task.status !== 'failed') {
      return;
    }

    this.messenger?.taskFailed(task, error);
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

    return {
      connection: this.connection.status,
      connectionError: this.connection.lastError ?? null,
      extensionId: browser.runtime.id,
      tasks,
      activeTask,
      resultCount: await this.results.count(),
    };
  }

  private async publish(): Promise<void> {
    if (!this.initialized) {
      return;
    }
    broadcastState(await this.snapshot());
  }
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
