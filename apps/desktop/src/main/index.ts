import { app, BrowserWindow, session } from 'electron';

import { createAppPaths } from './app-paths';
import { registerLifecycle } from './lifecycle';
import { createLogger } from './logging/logger';
import { buildContentSecurityPolicy, installCsp } from './security/csp';
import { resolveDevServerUrl } from './security/dev-mode';
import { installNavigationGuard } from './security/navigation';
import { installPermissionHandlers } from './security/permissions';
import { createDesktopContainer, type DesktopContainer } from './services/container';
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
let shuttingDown = false;

app.on('before-quit', (event) => {
  if (shuttingDown || desktopContainer === undefined) {
    return;
  }

  event.preventDefault();
  shuttingDown = true;
  unsubscribeEvents?.();
  void desktopContainer.stop().finally(() => {
    app.quit();
  });
});

async function bootstrap(): Promise<void> {
  const logger = createLogger();
  const appPaths = createAppPaths();
  logger.info({ userData: appPaths.userData }, 'product intelligence starting');

  const defaultSession = session.defaultSession;
  installCsp(defaultSession, buildContentSecurityPolicy({ devServerUrl }));
  installPermissionHandlers(defaultSession);
  installNavigationGuard(app, devServerUrl, getRendererRoot());

  const container = createDesktopContainer({
    appPaths,
    logger,
    // Packaged builds copy the Drizzle migrations into `<resources>/drizzle`
    // through the database package build script.
    ...(app.isPackaged
      ? {
          migrationsFolder: `${process.resourcesPath}/drizzle`,
          resourcesPath: process.resourcesPath,
        }
      : {}),
  });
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

  // TODO(Task 1.2/1.6): register the IPC router once it exists:
  //   registerIpcHandlers(ipcMain, {
  //     research: createResearchIpcHandlers(container.core.researchService),
  //     container,
  //   });
  // The handler map lives in `src/main/ipc/handlers/research.ts` and is ready.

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
