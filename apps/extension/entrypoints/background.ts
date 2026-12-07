import {
  CollectResultPayloadSchema,
  CollectTaskPayloadSchema,
  type MessageEnvelope,
} from '@product-intelligence/contracts';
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
  createNativeClient,
  NATIVE_HOST_TOKEN_STORAGE_KEY,
  type NativeClient,
  type NativeClientStatus,
} from '../messaging/native-client';
import { CheckpointStore } from '../storage/checkpoint-store';
import { ResultStore } from '../storage/result-store';
import { TaskStore } from '../storage/task-store';
import { TaskDispatcher } from '../task-engine/dispatcher';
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
  private readonly router = new EventRouter();
  private connection: NativeClientStatus = { status: 'disconnected' };
  private started: Promise<void> | null = null;
  private initialized = false;

  /** Idempotent bootstrap shared by messages, alarms and startup. */
  start(): Promise<void> {
    this.started ??= this.bootstrap();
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
          return { ok: true, state: await this.snapshot() };
        case 'task.resume':
          await this.dispatcher.resume(request.taskId);
          return { ok: true, state: await this.snapshot() };
        case 'task.cancel':
          await this.dispatcher.cancel(request.taskId);
          await this.scheduler.release(request.taskId);
          await this.tabs.closeAllTaskTabs();
          return { ok: true, state: await this.snapshot() };
        case 'native.reconnect':
          await this.reconnect();
          return { ok: true, state: await this.snapshot() };
        case 'native.token':
          await this.saveToken(request.token);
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
    this.dispatcher = new TaskDispatcher({
      store: this.store,
      onChange: () => {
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

    const token = await this.readToken();
    this.bindNative(token);
    if (token !== '') {
      await this.nativeClient?.connect();
    } else {
      this.connection = {
        status: 'disconnected',
        lastError: 'Native host token is not configured',
      };
      await this.publish();
    }

    this.initialized = true;
  }

  private bindNative(token: string): void {
    this.nativeClient = createNativeClient(token);
    this.nativeClient.onStatus((status) => {
      this.connection = status;
      void this.publish();
    });
    this.nativeClient.onEnvelope((envelope) => {
      this.router.dispatch(envelope);
    });
  }

  private async reconnect(): Promise<void> {
    const token = await this.readToken();
    this.nativeClient?.disconnect();
    this.bindNative(token);
    if (token === '') {
      this.connection = {
        status: 'disconnected',
        lastError: 'Native host token is not configured',
      };
      await this.publish();
      return;
    }
    await this.nativeClient?.connect();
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
        case 'collect.result': {
          const payload = CollectResultPayloadSchema.safeParse(envelope.payload);
          if (!payload.success) {
            console.error('[background] dropped collect.result with an invalid payload');
            return;
          }
          await this.results.append({
            ...(payload.data.chunkIndex === undefined
              ? {}
              : { chunkIndex: payload.data.chunkIndex }),
            ...(payload.data.pageIndex === undefined ? {} : { pageIndex: payload.data.pageIndex }),
            ...(payload.data.totalChunks === undefined
              ? {}
              : { totalChunks: payload.data.totalChunks }),
            platform: payload.data.platform,
            taskId: payload.data.taskId,
            pageUrl: payload.data.pageUrl,
            records: payload.data.records,
            extractedAt: payload.data.extractedAt,
            warnings: payload.data.warnings,
          });

          const task = await this.dispatcher.get(payload.data.taskId);
          if (task !== undefined) {
            await this.dispatcher.recordProgress(payload.data.taskId, {
              recordsCollected: task.recordsCollected + payload.data.records.length,
              resultCount: (task.resultCount ?? 0) + 1,
              ...(payload.data.nextCheckpoint === undefined
                ? {}
                : { checkpoint: payload.data.nextCheckpoint }),
            });
            if (payload.data.nextCheckpoint !== undefined) {
              await this.checkpoints.save({
                taskId: payload.data.taskId,
                updatedAt: new Date().toISOString(),
                cursor: payload.data.nextCheckpoint,
                url: payload.data.pageUrl,
              });
            }
          }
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
            await this.dispatcher.resume(taskId);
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
        default:
          return;
      }

      await this.publish();
    } catch (error) {
      console.error(`[background] failed to handle ${envelope.type}`, error);
    }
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

  private async readToken(): Promise<string> {
    const stored = await browser.storage.local.get(NATIVE_HOST_TOKEN_STORAGE_KEY);
    const value = stored[NATIVE_HOST_TOKEN_STORAGE_KEY];
    return typeof value === 'string' ? value : '';
  }

  private async saveToken(token: string): Promise<void> {
    await browser.storage.local.set({ [NATIVE_HOST_TOKEN_STORAGE_KEY]: token.trim() });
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
