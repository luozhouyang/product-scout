import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import path, { join } from 'node:path';
import type { Logger } from 'pino';

import {
  createLanguageModel,
  createResearchAgent,
  createToolApprovalPolicy,
  guardToolSet,
  RESEARCH_AGENT_SYSTEM_PROMPT,
} from '@product-scout/agent-runtime';
import { AgentRepository } from '@product-scout/database';
import { createInProcessClient, type McpServices } from '@product-scout/mcp-server';
import type { IpcEventChannel } from '@product-scout/contracts';

import { AgentService } from './agent/agent-service';
import { AgentStreamRegistry } from './agent/stream-registry';
import { createAppPaths } from './app-paths';
import { cleanupLegacyNativeMessaging } from './channel/legacy-cleanup.ts';
import { createDesktopChannelService, type ChannelService } from './channel/service';
import { ChannelStateStore } from './channel/state-store.ts';
import { createStatusForwarder } from './channel/status-forwarder';
import { createAgentChatIpcHandlers } from './ipc/handlers/agent-chat';
import { createAiProvidersIpcHandlers } from './ipc/handlers/ai-providers';
import { createDataSourcesIpcHandlers } from './ipc/handlers/data-sources';
import { createEvidenceIpcHandlers } from './ipc/handlers/evidence';
import { createMarketIpcHandlers } from './ipc/handlers/market';
import { createOpportunitiesIpcHandlers } from './ipc/handlers/opportunities';
import { createProfitIpcHandlers } from './ipc/handlers/profit';
import { createReportsIpcHandlers } from './ipc/handlers/reports';
import { createResearchIpcHandlers } from './ipc/handlers/research';
import { createSourcingIpcHandlers } from './ipc/handlers/sourcing';
import { registerIpcHandlers } from './ipc/router';
import { registerLifecycle } from './lifecycle';
import { createLogger } from './logging/logger';
import { buildContentSecurityPolicy, installCsp } from './security/csp';
import { resolveDevServerUrl } from './security/dev-mode';
import { installNavigationGuard } from './security/navigation';
import { installPermissionHandlers } from './security/permissions';
import { acquireSingleInstanceLock } from './single-instance';
import { createDesktopContainer, type DesktopContainer } from './services/container';
import { AiProviderService } from './services/ai-provider-service';
import { AiProviderSettingsStore, toProviderSettingsPort } from './services/ai-provider-settings';
import { createDatabaseService, resolveMigrationsFolder } from './services/database-service';
import { SecretStore } from './services/secret-store';
import { createMainWindow, getRendererRoot, loadMainWindow } from './windows/main-window';

const APP_NAME = 'Product Intelligence';

/**
 * Loopback channel port. E2E specs run in parallel and each needs its own
 * port; the Playwright config sets `PI_CHANNEL_PORT=0` so the OS assigns a
 * free one. Unset (or invalid) keeps the documented production default.
 */
function readChannelPort(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    return undefined;
  }
  return port;
}

const channelPortOverride = readChannelPort(process.env.PI_CHANNEL_PORT);

app.setName(APP_NAME);
// Enforced before the app is ready so every renderer is sandboxed, including
// windows created before our own lifecycle hooks run.
app.enableSandbox();

const devServerUrl = resolveDevServerUrl(app.isPackaged, process.env.ELECTRON_RENDERER_URL);
const userDataOverride = app.isPackaged ? undefined : process.env.PI_USER_DATA_DIR;
if (userDataOverride) {
  app.setPath('userData', userDataOverride);
}

let desktopContainer: DesktopContainer | undefined;
let unsubscribeEvents: (() => void) | undefined;
let appLogger: Logger | undefined;
let shuttingDown = false;
// Assigned inside `bootstrap` once the main window exists. A second launch
// focuses this window instead of running a second copy against the same port.
let focusExistingWindow: (() => void) | undefined;

// Only one instance may own the loopback channel port. A second launch quits
// immediately (rather than binding a dead channel) and instead surfaces the
// already-running window.
const hasSingleInstanceLock = acquireSingleInstanceLock({
  app,
  focusExistingWindow: () => focusExistingWindow?.(),
});

app.on('before-quit', (event) => {
  if (shuttingDown || desktopContainer === undefined) {
    appLogger?.flush();
    return;
  }

  event.preventDefault();
  shuttingDown = true;
  unsubscribeEvents?.();
  void desktopContainer.stop().finally(() => {
    appLogger?.flush();
    app.quit();
  });
});

async function bootstrap(): Promise<void> {
  const appPaths = createAppPaths();
  // One logger per process; every module and IPC handler shares this instance
  // (and therefore one pino-roll transport).
  const logger = createLogger({ logsDir: appPaths.logs });
  appLogger = logger;
  logger.info({ userData: appPaths.userData }, 'product intelligence starting');

  // One-time removal of the native messaging configuration written by the
  // pre-WebSocket transport. Idempotent: the version marker is only recorded
  // after a fully successful pass, and any failure (including an unreadable
  // state file) is logged without blocking startup so the next launch retries.
  try {
    const startupStateStore = new ChannelStateStore(
      path.join(appPaths.userData, 'channel', 'state.json'),
    );
    if ((await startupStateStore.read()).legacyCleanupVersion < 1) {
      const result = await cleanupLegacyNativeMessaging({ userDataDir: appPaths.userData });
      if (result.ok) {
        await startupStateStore.update({ legacyCleanupVersion: 1 });
      } else {
        logger.warn({ failures: result.failures }, 'legacy native messaging cleanup incomplete');
      }
    }
  } catch (error) {
    logger.warn({ err: error }, 'legacy native messaging cleanup failed');
  }

  const defaultSession = session.defaultSession;
  installCsp(defaultSession, buildContentSecurityPolicy({ devServerUrl }));
  installPermissionHandlers(defaultSession);
  installNavigationGuard(app, devServerUrl, getRendererRoot());

  // The bundled main file freezes import.meta.url, so both development and
  // packaged builds receive an explicit migrations folder.
  const migrationsFolder = resolveMigrationsFolder({
    isPackaged: app.isPackaged,
    ...(app.isPackaged ? { resourcesPath: process.resourcesPath } : {}),
    appPath: app.getAppPath(),
  });

  // Forwards a validated IPC event to every renderer window. Defined before the
  // container so the container's `onStatusChanged` callback can use it.
  const sendToRenderers = (channelName: IpcEventChannel, payload: unknown): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send(channelName, payload);
      }
    }
  };

  // The channel service is built from the container below, so it is declared
  // up front and read lazily: connection transitions fire only once the server
  // starts, by which point the channel service exists.
  let channel: ChannelService | undefined;

  const forwardChannelStatus = createStatusForwarder({
    channel: () => channel,
    send: sendToRenderers,
  });

  let container: DesktopContainer;
  try {
    container = createDesktopContainer({
      appPaths,
      logger,
      migrationsFolder,
      appVersion: app.getVersion(),
      onStatusChanged: forwardChannelStatus,
      ...(channelPortOverride === undefined ? {} : { channelPort: channelPortOverride }),
    });
  } catch (error) {
    // A migration/schema failure must stop startup instead of continuing with
    // a partially usable database.
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ err: error }, 'database initialization failed');
    dialog.showErrorBox(
      'Product Intelligence could not open its database',
      `The local database or its migrations failed to load.\n\n${message}`,
    );
    app.exit(1);
    return;
  }
  desktopContainer = container;

  // Forward core events to every renderer. IPC event channels are part of the
  // contracts package, so the renderer validates the same shapes.
  unsubscribeEvents = container.events.onAny((channel, payload) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send(channel, payload);
      }
    }
  });

  // AI provider metadata and encrypted API keys live beside the database under
  // the app's user-data directory. Provider settings are non-secret JSON; keys
  // go through Electron `safeStorage` and are never logged or returned by IPC.
  const secretStore = new SecretStore({
    filePath: join(appPaths.userData, 'secrets.json'),
    safeStorage,
  });
  const providerSettings = new AiProviderSettingsStore({
    filePath: join(appPaths.userData, 'ai-providers.json'),
  });
  const aiProviderService = new AiProviderService({
    settings: toProviderSettingsPort(providerSettings, secretStore),
    secretStore,
  });
  const aiHandlers = createAiProvidersIpcHandlers({
    settings: providerSettings,
    secretStore,
    providerService: aiProviderService,
  });
  const dataSourceHandlers = createDataSourcesIpcHandlers({
    dataSources: container.core.repositories.platforms,
  });

  // The research agent talks to the same tool registry that the stdio MCP
  // server exposes. Building it from the core container keeps every tool on an
  // application service; the client is in-process, so no extra socket or child
  // process is needed in the normal application mode.
  const mcpServices: McpServices = {
    listings: container.core.repositories.listings,
    observations: container.core.repositories.observations,
    opportunities: container.core.repositories.opportunities,
    profits: container.core.repositories.profits,
    evidence: container.core.repositories.evidence,
    research: container.core.researchService,
    reports: container.core.repositories.research,
    sellers: container.core.repositories.sellers,
    intelligence: container.core.intelligence,
    profitEngine: container.core.profitEngine,
    reportEngine: container.core.reportEngine,
  };
  const mcpClient = await createInProcessClient(mcpServices);
  const researchTools = guardToolSet(await mcpClient.tools());
  const toolApproval = createToolApprovalPolicy(
    new Map(
      mcpClient.definitions.map((definition) => [definition.name, { mutates: definition.mutates }]),
    ),
  );

  // The direct research chat. `resolveDefault` reads the enabled provider and
  // decrypts its key in this process; the model id travels back for usage
  // metadata. Both the tool set and the approval policy come from the same MCP
  // definitions, so mutating tools cannot run without user approval.
  const agentService = new AgentService({
    resolveModel: async () => {
      const config = await aiProviderService.resolveDefault();
      return { model: createLanguageModel(config), modelId: config.model };
    },
    createAgent: (model) =>
      createResearchAgent({
        model,
        tools: researchTools,
        instructions: RESEARCH_AGENT_SYSTEM_PROMPT,
        toolApproval,
      }),
    repository: new AgentRepository(container.core.database.db),
    streams: new AgentStreamRegistry(),
    // Decrypted fresh per run so keys saved after startup are covered. One
    // unreadable secret is skipped (see `listConfiguredSecrets`) rather than
    // disabling redaction for every other provider.
    resolveSecrets: () => aiProviderService.listConfiguredSecrets(),
  });

  // The browser channel service exposes pairing status and revocation to the
  // renderer over the extension.* IPC channels. Its `status` reads the live
  // container each call, so the port and pending state stay current. Revocation
  // goes through the container so the authenticated socket is closed too.
  channel = createDesktopChannelService({
    pairing: container.pairing,
    status: () => container.channelStatus,
    revoke: () => container.revokePairing(),
  });

  // Channels without a service yet resolve to a structured NOT_IMPLEMENTED
  // error, so the renderer never hits Electron's opaque missing-handler fault.
  registerIpcHandlers(
    ipcMain,
    {
      app: {
        getInfo: () => ({
          name: APP_NAME,
          version: app.getVersion(),
          isPackaged: app.isPackaged,
          platform: process.platform as 'darwin' | 'win32' | 'linux',
          userDataPath: appPaths.userData,
        }),
      },
      channel,
      research: createResearchIpcHandlers(container.core.researchService, {
        reportsDir: appPaths.reports,
      }),
      evidence: createEvidenceIpcHandlers({
        evidence: container.core.repositories.evidence,
      }),
      opportunities: createOpportunitiesIpcHandlers({
        opportunities: container.core.repositories.opportunities,
      }),
      market: createMarketIpcHandlers({
        listings: container.core.repositories.listings,
        reviews: container.core.repositories.reviews,
        keywords: container.core.repositories.keywords,
      }),
      profit: createProfitIpcHandlers({
        profitEngine: container.core.profitEngine,
        profits: container.core.repositories.profits,
      }),
      sourcing: createSourcingIpcHandlers({
        profits: container.core.repositories.profits,
      }),
      reports: createReportsIpcHandlers({
        research: container.core.repositories.research,
        opportunities: container.core.repositories.opportunities,
        evidence: container.core.repositories.evidence,
        appPaths: { reports: appPaths.reports },
        openPath: (filePath) => shell.openPath(filePath),
      }),
      database: createDatabaseService({
        handle: container.core.database,
        databasePath: container.databasePath,
        backupsDir: join(appPaths.database, 'backups'),
      }),
      platforms: {
        list: () => container.core.repositories.platforms.list(),
        setEnabled: (id, enabled) => {
          container.core.repositories.platforms.setEnabled(id, enabled);
          const platform = container.core.repositories.platforms.findById(id);
          if (platform === undefined) {
            throw new Error(`platform not found: ${id}`);
          }
          return platform;
        },
        update: (id, displayName) =>
          container.core.repositories.platforms.updateDisplayName(id, displayName),
      },
      agentChat: createAgentChatIpcHandlers(agentService),
      ai: aiHandlers,
      dataSources: dataSourceHandlers,
    },
    {
      allowedOrigins: devServerUrl === undefined ? [] : [new URL(devServerUrl).origin],
      logger,
    },
  );

  registerLifecycle({
    createMainWindow: () => {
      const window = createMainWindow();
      void loadMainWindow(window, devServerUrl);
      return window;
    },
  });

  // The main window must exist before a pairing request can be surfaced, so it
  // is created (and recreated/focused on demand) before the channel starts.
  let mainWindow = createMainWindow();
  await loadMainWindow(mainWindow, devServerUrl);

  function revealMainWindow(): void {
    if (mainWindow.isDestroyed()) {
      mainWindow = createMainWindow();
      void loadMainWindow(mainWindow, devServerUrl);
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }

  // Expose the window-reveal helper to the `second-instance` handler registered
  // before the app was ready.
  focusExistingWindow = revealMainWindow;

  // Pairing events are forwarded directly (not via container.events) because
  // they also reveal/focus the window and re-read the channel status.
  container.pairing.on('pairingRequest', (request) => {
    revealMainWindow();
    sendToRenderers('extension.pairingRequest', request);
  });

  // Pairing transitions (approve/deny/revoke) re-read the combined status. The
  // container's `onStatusChanged` (wired above) covers connection transitions,
  // so the renderer's "Connected" badge also updates after the socket goes
  // active/disconnected, not only when pairing state changes.
  container.pairing.on('statusChanged', () => {
    forwardChannelStatus();
  });

  try {
    await container.start();
  } catch (error) {
    // A busy/stale socket must not make the whole application unusable; the
    // settings screen can retry the connection later. The contract has no
    // error field for the extension status, so log it and report the channel
    // as disconnected rather than crashing.
    logger.error({ err: error }, 'browser channel server failed to start');
    forwardChannelStatus();
  }
}

if (hasSingleInstanceLock) {
  app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      console.error('Failed to start Product Intelligence', error);
      app.quit();
    });
}
