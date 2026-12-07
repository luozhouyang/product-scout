import { join } from 'node:path';

import {
  createCoreContainer,
  type CollectionTransport,
  type CoreContainer,
} from '@product-intelligence/core/container';
import { createExtensionCollectionGateway } from '@product-intelligence/connectors';
import type {
  CollectResultPayload,
  MessageEnvelope,
  NativeHostConfig,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import type { Logger } from 'pino';

import { createAppPaths, type AppPaths } from '../app-paths';
import { ExtensionGateway } from '../native-messaging/gateway';
import {
  installNativeHostFromResources,
  type NativeHostInstallation,
} from '../native-messaging/host-installer';
import { startNativeMessagingServer, type NativeMessagingServer } from '../native-messaging/server';
import type { ExecFn, NativeHostBrowser } from '../native-messaging/wire';
import {
  createNativeHostConfig,
  readNativeHostConfig,
  writeNativeHostConfig,
} from '../native-messaging/wire';

/**
 * Desktop composition root.
 *
 * Owns the resources whose lifetime is the application process: the SQLite
 * handle (through the core container), the native messaging socket server and
 * the extension gateway. The IPC router is intentionally not imported here;
 * Task 1.2 registers handlers against this container.
 */

export interface DesktopContainerOptions {
  /** Defaults to `createAppPaths()`. */
  appPaths?: AppPaths;
  /** Defaults to `<userData>/database/product-intelligence.sqlite`. */
  databasePath?: string;
  /** Packaged builds pass `<resources>/drizzle`. */
  migrationsFolder?: string;
  runMigrations?: boolean;
  /** Folder containing `native-host/native-host-<platform>-<arch>`. */
  resourcesPath?: string;
  logger?: Logger;
  now?: () => Date;
  /**
   * Internal bridge used by `createDesktopContainer`: the gateway is created
   * before the server so the core transport can reference it. Not part of the
   * public shutdown contract.
   */
  onServerChanged?: (server: NativeMessagingServer | undefined) => void;
}

export interface InstallNativeHostOptions {
  /** Extension ids allowed to talk to the native host (required). */
  extensionIds: readonly string[];
  /** Explicit binary path; otherwise resolved from `resourcesPath`. */
  hostPath?: string;
  resourcesPath?: string;
  browsers?: readonly NativeHostBrowser[];
  exec?: ExecFn;
}

export interface ExtensionConnectionStatus {
  connected: boolean;
  connectionCount: number;
  socketPath?: string;
}

export class DesktopContainer {
  readonly appPaths: AppPaths;
  readonly core: CoreContainer;
  readonly gateway: ExtensionGateway;
  readonly databasePath: string;

  private readonly logger: Logger | undefined;
  private readonly resourcesPath: string | undefined;
  private readonly onServerChanged:
    | ((server: NativeMessagingServer | undefined) => void)
    | undefined;
  private readonly unsubscribeGateway: () => void;
  private server: NativeMessagingServer | undefined;
  /** Survives config-file removal so a reinstall keeps the running server token. */
  private nativeHostConfig: NativeHostConfig | undefined;
  private startPromise: Promise<void> | undefined;
  private stopPromise: Promise<void> | undefined;
  /** True until the first authenticated envelope of a (re)connection. */
  private awaitingReconnect = true;

  constructor(
    appPaths: AppPaths,
    core: CoreContainer,
    gateway: ExtensionGateway,
    options: DesktopContainerOptions = {},
  ) {
    this.appPaths = appPaths;
    this.core = core;
    this.gateway = gateway;
    this.databasePath = options.databasePath ?? defaultDatabasePath(appPaths);
    this.logger = options.logger;
    this.resourcesPath = options.resourcesPath;
    this.onServerChanged = options.onServerChanged;
    this.unsubscribeGateway = gateway.onEvent((event) => {
      if (event.type === 'task.completed') {
        this.core.collectionService.handleCompleted(event.taskId);
      } else if (event.type === 'task.failed') {
        this.core.collectionService.handleFailed(event.taskId, event.error);
      }
    });
  }

  get events() {
    return this.core.events;
  }

  get socketPath(): string | undefined {
    return this.server?.socketPath;
  }

  get extensionStatus(): ExtensionConnectionStatus {
    const count = this.server?.connectionCount ?? 0;
    return {
      connected: count > 0,
      connectionCount: count,
      ...(this.server === undefined ? {} : { socketPath: this.server.socketPath }),
    };
  }

  /**
   * Live native-host token/socket config. Installs reuse this token so a
   * manifest written while the app is open cannot invalidate the bridge.
   */
  getNativeHostConfig(): Promise<NativeHostConfig> {
    return this.loadOrCreateNativeHostConfig();
  }

  /** Starts the native messaging socket server. Idempotent. */
  start(): Promise<void> {
    if (this.startPromise === undefined) {
      this.startPromise = this.startServer().catch((error: unknown) => {
        this.startPromise = undefined;
        throw error;
      });
    }
    return this.startPromise;
  }

  private async startServer(): Promise<void> {
    if (this.server !== undefined) {
      return;
    }

    const config = await this.loadOrCreateNativeHostConfig();
    const server = await startNativeMessagingServer({
      socketPath: config.socketPath,
      token: config.token,
      onEnvelope: (envelope) => this.handleEnvelope(envelope),
      onDisconnect: () => {
        this.awaitingReconnect = true;
        this.gateway.handleDisconnect();
      },
      onError: (error) => {
        this.logger?.error({ err: error }, 'native messaging server error');
      },
    });

    this.server = server;
    this.onServerChanged?.(server);
    this.logger?.info({ socketPath: config.socketPath }, 'native messaging server listening');

    const recovered = this.core.collectionService.recoverInterruptedTasks();
    if (recovered.length > 0) {
      this.logger?.info(
        { taskIds: recovered },
        'paused collection tasks interrupted by the previous process',
      );
    }
  }

  /**
   * Routes one authenticated extension envelope.
   *
   * Collection chunks feed the core collection service *before* the gateway
   * settles its pending promise, so a caller awaiting `gateway.sendTask` sees
   * the chunk already persisted. On ingestion failure the chunk is deliberately
   * not counted as delivered: a synthetic `task.failed` settles the gateway
   * with a retryable error and moves the research task out of `running`.
   */
  async handleEnvelope(envelope: MessageEnvelope): Promise<void> {
    if (envelope.source !== 'extension' || envelope.target !== 'desktop') {
      return;
    }

    if (this.awaitingReconnect) {
      this.awaitingReconnect = false;
      void this.core.collectionService.retryWaitingTasks().catch((error: unknown) => {
        this.logger?.error({ err: error }, 'failed to resume waiting collection tasks');
      });
    }

    try {
      if (envelope.type === 'collect.result') {
        try {
          await this.core.collectionService.handleResult(envelope.payload as CollectResultPayload);
        } catch (error) {
          this.logger?.error(
            { err: error, taskId: readTaskId(envelope) },
            'collection chunk ingestion failed',
          );
          this.failIngestion(envelope, error);
          return;
        }

        this.gateway.handleEnvelope(envelope);
        return;
      }

      this.gateway.handleEnvelope(envelope);
    } catch (error) {
      this.logger?.error(
        { err: error, type: envelope.type },
        'failed to handle native messaging envelope',
      );
    }
  }

  /**
   * Converts an ingestion rejection into the same `task.failed` control event
   * the extension uses, so the gateway rejects `sendTask` with a retryable
   * error instead of quietly counting the chunk.
   */
  private failIngestion(envelope: MessageEnvelope, error: unknown): void {
    const taskId = readTaskId(envelope);
    if (taskId === undefined) {
      // Without an id we cannot target one pending task; reject every in-flight
      // task rather than leaving the gateway promise unresolved forever.
      this.logger?.warn(
        { envelopeId: envelope.id },
        'ingestion failed without a task id; rejecting all pending extension tasks',
      );
      this.gateway.handleDisconnect();
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    this.gateway.handleEnvelope({
      ...envelope,
      id: `${envelope.id}:ingestion-failed`,
      type: 'task.failed',
      timestamp: new Date().toISOString(),
      payload: { taskId, error: `INGESTION_FAILED: ${message}` },
    });
  }

  /**
   * Installs the native host manifest(s) for one or more extension ids.
   *
   * The running server's token is reused so an install performed while the app
   * is open does not invalidate the already-authenticated transport.
   */
  async installNativeHost(options: InstallNativeHostOptions): Promise<NativeHostInstallation> {
    if (options.extensionIds.length === 0) {
      throw new AppError('INVALID_INPUT', 'installNativeHost requires at least one extension id');
    }

    const config = await this.loadOrCreateNativeHostConfig();
    const resourcesPath = options.resourcesPath ?? this.resourcesPath;

    return installNativeHostFromResources({
      extensionIds: options.extensionIds,
      userDataDir: this.appPaths.userData,
      ...(resourcesPath === undefined ? {} : { resourcesPath }),
      ...(options.hostPath === undefined ? {} : { hostPath: options.hostPath }),
      ...(options.browsers === undefined ? {} : { browsers: options.browsers }),
      ...(options.exec === undefined ? {} : { exec: options.exec }),
      // Always reuse the live token: a new token would invalidate the running
      // transport until the app restarts.
      token: config.token,
    });
  }

  /** Closes the socket server, rejects in-flight tasks and the database. */
  stop(): Promise<void> {
    if (this.stopPromise === undefined) {
      this.stopPromise = this.stopResources();
    }
    return this.stopPromise;
  }

  private async stopResources(): Promise<void> {
    this.unsubscribeGateway();

    const server = this.server;
    this.server = undefined;
    this.onServerChanged?.(undefined);
    if (server !== undefined) {
      try {
        await server.close();
      } catch (error) {
        this.logger?.warn({ err: error }, 'failed to close native messaging server');
      }
    }

    this.gateway.dispose();
    // Let dispatch loops observe the rejected pending tasks before the SQLite
    // handle disappears.
    await this.core.collectionService.whenAllIdle().catch(() => undefined);
    this.core.events.clear();
    this.core.close();
  }

  private async loadOrCreateNativeHostConfig(): Promise<NativeHostConfig> {
    if (this.nativeHostConfig !== undefined) {
      return this.nativeHostConfig;
    }

    const configPath = this.appPaths.nativeHostConfig;
    try {
      const config = (await readNativeHostConfig({ configPath })).config;
      this.nativeHostConfig = config;
      return config;
    } catch (error) {
      if (!isMissingFile(error)) {
        throw error;
      }

      const config = createNativeHostConfig({ userDataDir: this.appPaths.userData });
      await writeNativeHostConfig(config, { configPath });
      this.nativeHostConfig = config;
      return config;
    }
  }
}

function defaultDatabasePath(appPaths: AppPaths): string {
  return join(appPaths.database, 'product-intelligence.sqlite');
}

function isMissingFile(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } } | undefined)?.cause;
  return cause !== undefined && cause.code === 'ENOENT';
}

function readTaskId(envelope: MessageEnvelope): string | undefined {
  const payload = envelope.payload;
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
    const taskId = (payload as Record<string, unknown>)['taskId'];
    if (typeof taskId === 'string' && taskId.length > 0) {
      return taskId;
    }
  }
  return typeof envelope.correlationId === 'string' && envelope.correlationId.length > 0
    ? envelope.correlationId
    : undefined;
}

/**
 * Builds the desktop container. The gateway is created first so the core
 * collection service can dispatch through it; the server is started explicitly
 * after the Electron app is ready (see `main/index.ts`).
 */
export function createDesktopContainer(options: DesktopContainerOptions = {}): DesktopContainer {
  const appPaths = options.appPaths ?? createAppPaths();
  const databasePath = options.databasePath ?? defaultDatabasePath(appPaths);

  // The gateway is created before the server because the core transport and the
  // gateway's own send path must exist during container construction. The
  // holder lets the server be attached later without exposing mutable state.
  const holder: { server: NativeMessagingServer | undefined } = { server: undefined };

  const gateway = new ExtensionGateway({
    send: (envelope) => {
      if (holder.server === undefined) {
        throw new AppError('BROWSER_DISCONNECTED', 'Native messaging server is not running', {
          retryable: true,
        });
      }
      holder.server.send(envelope);
    },
  });

  const transport: CollectionTransport = {
    sendTask: (request) => gateway.sendTask(request),
    sendControl: (request) => gateway.sendControl(request),
  };

  // Marketplace connectors share the same task transport, so connector-driven
  // collection and research-driven collection go through one extension path.
  const marketplaceGateway = createExtensionCollectionGateway({
    sendTask: (request) =>
      gateway.sendTask({
        platform: request.platform,
        action: request.action,
        url: request.url,
        ...(request.query === undefined ? {} : { query: request.query }),
        ...(request.maxItems === undefined ? {} : { maxItems: request.maxItems }),
        ...(request.checkpoint === undefined ? {} : { checkpoint: request.checkpoint }),
      }),
  });

  const core = createCoreContainer({
    databasePath,
    runMigrations: options.runMigrations ?? true,
    ...(options.migrationsFolder === undefined
      ? {}
      : { migrationsFolder: options.migrationsFolder }),
    ...(options.now === undefined ? {} : { now: options.now }),
    transport,
    marketplaceGateway,
  });

  return new DesktopContainer(appPaths, core, gateway, {
    ...options,
    onServerChanged: (server) => {
      holder.server = server;
    },
  });
}
