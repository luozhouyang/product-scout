import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import { join } from 'node:path';
import type { Logger } from 'pino';

import {
  buildSkillCatalogPrompt,
  createLanguageModel,
  createLoadSkillTool,
  createResearchAgent,
  createToolApprovalPolicy,
  guardToolSet,
  RESEARCH_AGENT_SYSTEM_PROMPT,
} from '@product-intelligence/agent-runtime';
import {
  McpConnectionManager,
  RateLimiter,
  buildExternalTools,
  closeSharedGuardedFetch,
  createAiSdkMcpClient,
  secretKeyFor,
} from '@product-intelligence/mcp-client';
import { AgentRepository } from '@product-intelligence/database';
import { createInProcessClient, type McpServices } from '@product-intelligence/mcp-server';

import { AgentService } from './agent/agent-service';
import { AgentStreamRegistry } from './agent/stream-registry';
import { createAppPaths } from './app-paths';
import { createAgentChatIpcHandlers } from './ipc/handlers/agent-chat';
import { createAiProvidersIpcHandlers } from './ipc/handlers/ai-providers';
import { createDataSourcesIpcHandlers } from './ipc/handlers/data-sources';
import { createMcpServersIpcHandlers } from './ipc/handlers/mcp-servers';
import { createSkillsIpcHandlers } from './ipc/handlers/skills';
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
import {
  createDesktopExtensionService,
  resolveDevelopmentNativeHostPath,
} from './native-messaging/host-installer';
import { createDesktopContainer, type DesktopContainer } from './services/container';
import { AiProviderService } from './services/ai-provider-service';
import { AiProviderSettingsStore, toProviderSettingsPort } from './services/ai-provider-settings';
import { McpSettingsStore } from './services/mcp-settings-store';
import { SkillCatalog } from './services/skill-catalog';
import { SkillSettingsStore } from './services/skill-settings-store';
import { createDatabaseService, resolveMigrationsFolder } from './services/database-service';
import { SecretStore } from './services/secret-store';
import { createMainWindow, getRendererRoot, loadMainWindow } from './windows/main-window';

const APP_NAME = 'Product Intelligence';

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
/** Set once MCP resources exist so the quit hook can release them. */
let shutdownMcp: () => void = () => undefined;

app.on('before-quit', (event) => {
  if (shuttingDown || desktopContainer === undefined) {
    appLogger?.flush();
    return;
  }

  event.preventDefault();
  shuttingDown = true;
  unsubscribeEvents?.();
  shutdownMcp();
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

  // External MCP servers and global skills. Server metadata is non-secret JSON;
  // credentials live in the existing encrypted SecretStore under
  // `mcp.<serverId>.<header>`. Skills are scanned read-only from the user's
  // global directories and only toggled here.
  const mcpSettings = new McpSettingsStore({
    filePath: join(appPaths.userData, 'mcp-servers.json'),
  });
  const skillSettings = new SkillSettingsStore({
    filePath: join(appPaths.userData, 'skill-settings.json'),
  });
  const skillCatalog = new SkillCatalog({ settings: skillSettings });
  const mcpManager = new McpConnectionManager({ createClient: createAiSdkMcpClient });
  /** `serverId\u0000requestsPerMinute` -> limiter, shared across runs. */
  const externalRateLimiters = new Map<string, RateLimiter>();
  shutdownMcp = () => {
    void mcpManager.closeAll().catch(() => undefined);
    void closeSharedGuardedFetch().catch(() => undefined);
  };

  const readSecretsFor = async (server: {
    id: string;
    secretHeaders: readonly string[];
  }): Promise<Record<string, string>> => {
    const resolved: Record<string, string> = {};
    for (const header of server.secretHeaders) {
      const value = await secretStore.get(secretKeyFor(server.id, header));
      if (value !== undefined) resolved[header] = value;
    }
    return resolved;
  };

  const readAllMcpSecrets = async (): Promise<Record<string, Record<string, string>>> => {
    const servers = await mcpSettings.list();
    const resolved: Record<string, Record<string, string>> = {};
    for (const server of servers) {
      resolved[server.id] = await readSecretsFor(server);
    }
    return resolved;
  };

  // Background preload so the first chat turn does not pay handshake latency.
  // Best-effort: a failure here is retried lazily inside `createAgent`.
  void (async () => {
    await mcpManager.connectAll(await mcpSettings.list(), await readAllMcpSecrets());
    await skillCatalog.scan();
  })().catch((error: unknown) => {
    logger.warn({ err: error }, 'mcp/skills preload failed');
  });

  // The direct research chat. `resolveDefault` reads the enabled provider and
  // decrypts its key in this process; the model id travels back for usage
  // metadata. Both the tool set and the approval policy come from the same MCP
  // definitions, so mutating tools cannot run without user approval.
  const agentService = new AgentService({
    resolveModel: async () => {
      const config = await aiProviderService.resolveDefault();
      return { model: createLanguageModel(config), modelId: config.model };
    },
    createAgent: async (model, context) => {
      const servers = (await mcpSettings.list()).filter((server) => server.enabled);

      // Cheap when everything is healthy; connects a newly added or
      // invalidated server, bounded by its own connectTimeoutMs.
      await mcpManager.connectAll(servers, await readAllMcpSecrets());

      // One bucket per (server, rate) that outlives a single run: the limiter
      // only bounds a run if its tokens are shared, and `requestsPerMinute` is
      // a wall-clock rate, not a per-run quota. A changed rate gets a new
      // bucket on the next run without a restart.
      const external = await buildExternalTools({
        servers,
        manager: mcpManager,
        rateLimiterFor: (server) => {
          const key = `${server.id}\u0000${server.requestsPerMinute}`;
          let limiter = externalRateLimiters.get(key);
          if (limiter === undefined) {
            limiter = new RateLimiter({ requestsPerMinute: server.requestsPerMinute });
            externalRateLimiters.set(key, limiter);
          }
          return limiter;
        },
      });

      // The startup preload races the first chat turn. Scanning is cheap and
      // idempotent, so guarantee a populated catalog before building the prompt.
      if (skillCatalog.list().length === 0) {
        await skillCatalog.scan();
      }
      const skills = skillCatalog.candidates(context.skillOverrides);
      const skillPrompt = buildSkillCatalogPrompt(skills);

      const unavailable = servers
        .filter((server) => mcpManager.getStatus(server.id) === 'error')
        .map((server) => `- ${server.name}: unavailable`)
        .join('\n');

      const instructions = [
        RESEARCH_AGENT_SYSTEM_PROMPT,
        skillPrompt,
        unavailable.length === 0
          ? ''
          : `## Unavailable data sources\n\n${unavailable}\n\nSay so instead of guessing.`,
      ]
        .filter((part) => part.length > 0)
        .join('\n\n');

      // Record external-tool provenance for the persisted tool-call rows.
      for (const [name, origin] of external.mapping) {
        context.toolOrigins.set(name, {
          serverId: origin.serverId,
          originalName: origin.originalName,
        });
      }

      return createResearchAgent({
        model,
        // `researchTools` are already fenced by `guardToolSet`; fence only the
        // added tools, or their output would be JSON-escaped twice. Skill bodies
        // are user-installed (§6.5), so `load_skill` is not untrusted output.
        tools: {
          ...researchTools,
          ...guardToolSet(external.tools),
          load_skill: createLoadSkillTool({ skills }),
        },
        instructions,
        toolApproval: { ...toolApproval, ...external.approval },
      });
    },
    repository: new AgentRepository(container.core.database.db),
    streams: new AgentStreamRegistry(),
    // Decrypted fresh per run so keys saved after startup are covered. One
    // unreadable secret is skipped (see `listConfiguredSecrets`) rather than
    // disabling redaction for every other provider.
    resolveSecrets: () => aiProviderService.listConfiguredSecrets(),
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
      extension: createDesktopExtensionService({
        userDataDir: appPaths.userData,
        ...(app.isPackaged
          ? { resourcesPath: process.resourcesPath }
          : { hostPath: resolveDevelopmentNativeHostPath({ appPath: app.getAppPath() }) }),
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
        update: (id, displayName) =>
          container.core.repositories.platforms.updateDisplayName(id, displayName),
      },
      agentChat: createAgentChatIpcHandlers(agentService),
      ai: aiHandlers,
      dataSources: dataSourceHandlers,
      mcpServers: createMcpServersIpcHandlers({
        store: mcpSettings,
        secretStore,
        connection: mcpManager,
        resolveSecrets: (server) => readSecretsFor(server),
      }),
      skills: createSkillsIpcHandlers({ settings: skillSettings, catalog: skillCatalog }),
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
