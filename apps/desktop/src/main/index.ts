import { app, BrowserWindow, dialog, ipcMain, safeStorage, session } from 'electron';
import { join } from 'node:path';
import type { Logger } from 'pino';

import {
  createAgentTools,
  createLanguageModel,
  createResearchAgent,
  createToolApprovalPolicy,
  RESEARCH_AGENT_SYSTEM_PROMPT,
  type ToolProvider,
} from '@product-intelligence/agent-runtime';
import { AgentRepository } from '@product-intelligence/database';
import { AppError } from '@product-intelligence/shared';

import { AgentService } from './agent/agent-service';
import { AgentStreamRegistry } from './agent/stream-registry';
import { createAppPaths } from './app-paths';
import { createAgentChatIpcHandlers } from './ipc/handlers/agent-chat';
import { createAiProvidersIpcHandlers } from './ipc/handlers/ai-providers';
import { createReportsIpcHandlers } from './ipc/handlers/reports';
import { createResearchIpcHandlers } from './ipc/handlers/research';
import { registerIpcHandlers } from './ipc/router';
import { registerLifecycle } from './lifecycle';
import { createLogger } from './logging/logger';
import { buildContentSecurityPolicy, installCsp } from './security/csp';
import { resolveDevServerUrl } from './security/dev-mode';
import { installNavigationGuard } from './security/navigation';
import { installPermissionHandlers } from './security/permissions';
import { createDesktopExtensionService } from './native-messaging/host-installer';
import { createDesktopContainer, type DesktopContainer } from './services/container';
import { AiProviderService } from './services/ai-provider-service';
import { AiProviderSettingsStore, toProviderSettingsPort } from './services/ai-provider-settings';
import { createDatabaseService, resolveMigrationsFolder } from './services/database-service';
import { SecretStore } from './services/secret-store';
import { createMainWindow, getRendererRoot, loadMainWindow } from './windows/main-window';

const APP_NAME = 'Product Intelligence';

/**
 * Empty research-tool registry.
 *
 * The concrete research tools and the in-process MCP client are not built yet;
 * the typed `ToolProvider` (agent-runtime `createAgentTools`) is the registry's
 * integration point. Keeping it empty is intentional: the agent must not be
 * given invented or placeholder tools. A call can only arrive here if a future
 * registry exposes a name without a body, which is a bug worth surfacing.
 */
const EMPTY_TOOL_PROVIDER: ToolProvider = {
  names: [],
  call: async () => {
    throw new AppError('NOT_IMPLEMENTED', 'No research tools are registered yet');
  },
};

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

  let container: DesktopContainer;
  try {
    container = createDesktopContainer({
      appPaths,
      logger,
      migrationsFolder,
      ...(app.isPackaged ? { resourcesPath: process.resourcesPath } : {}),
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

  try {
    await container.start();
  } catch (error) {
    // A busy/stale socket must not make the whole application unusable; the
    // settings screen can retry the connection later.
    logger.error({ err: error }, 'native messaging server failed to start');
  }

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

  // Every configured provider key, decrypted fresh per run so keys saved after
  // startup are covered. Both the metadata and the plaintext values stay in
  // this closure: they are never logged, returned over IPC, or persisted.
  const resolveProviderSecrets = async (): Promise<readonly string[]> => {
    const providers = await providerSettings.list();
    const values = await Promise.all(
      providers.map(async (provider) => secretStore.get(provider.id)),
    );
    return values.filter((value): value is string => value !== undefined && value.length > 0);
  };

  // The direct research chat. `resolveDefault` reads the enabled provider and
  // decrypts its key in this process; the model id travels back for usage
  // metadata. The empty tool provider and approval policy are intentional until
  // the research tool registry/MCP client lands (see `EMPTY_TOOL_PROVIDER`).
  const agentService = new AgentService({
    resolveModel: async () => {
      const config = await aiProviderService.resolveDefault();
      return { model: createLanguageModel(config), modelId: config.model };
    },
    createAgent: (model) =>
      createResearchAgent({
        model,
        tools: createAgentTools(EMPTY_TOOL_PROVIDER),
        instructions: RESEARCH_AGENT_SYSTEM_PROMPT,
        toolApproval: createToolApprovalPolicy(new Map()),
      }),
    repository: new AgentRepository(container.core.database.db),
    streams: new AgentStreamRegistry(),
    resolveSecrets: resolveProviderSecrets,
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
      research: createResearchIpcHandlers(container.core.researchService),
      reports: createReportsIpcHandlers({
        research: container.core.repositories.research,
        opportunities: container.core.repositories.opportunities,
        evidence: container.core.repositories.evidence,
        appPaths: { reports: appPaths.reports },
      }),
      database: createDatabaseService({
        handle: container.core.database,
        databasePath: container.databasePath,
        backupsDir: join(appPaths.database, 'backups'),
      }),
      extension: createDesktopExtensionService({
        userDataDir: appPaths.userData,
        ...(app.isPackaged ? { resourcesPath: process.resourcesPath } : {}),
        connectionStatus: () => container.extensionStatus,
        // Reuse the live token/socket; an install must not invalidate the
        // already-authenticated native-messaging connection.
        nativeHostConfig: () => container.getNativeHostConfig(),
        // The extension id is persisted through the settings UI; the service
        // falls back to PI_EXTENSION_ID/PI_EXTENSION_IDS for development/CI.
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
      },
      agentChat: createAgentChatIpcHandlers(agentService),
      ai: aiHandlers,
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

  const mainWindow = createMainWindow();
  await loadMainWindow(mainWindow, devServerUrl);
}

app
  .whenReady()
  .then(bootstrap)
  .catch((error: unknown) => {
    console.error('Failed to start Product Intelligence', error);
    app.quit();
  });
