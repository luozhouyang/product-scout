import { app, session } from 'electron';

import { createAppPaths } from './app-paths';
import { registerLifecycle } from './lifecycle';
import { createLogger } from './logging/logger';
import { buildContentSecurityPolicy, installCsp } from './security/csp';
import { installNavigationGuard } from './security/navigation';
import { installPermissionHandlers } from './security/permissions';
import { createMainWindow, loadMainWindow } from './windows/main-window';

const APP_NAME = 'Product Intelligence';

app.setName(APP_NAME);
// Enforced before the app is ready so every renderer is sandboxed, including
// windows created before our own lifecycle hooks run.
app.enableSandbox();

const devServerUrl = process.env.ELECTRON_RENDERER_URL;

async function bootstrap(): Promise<void> {
  const logger = createLogger();
  const appPaths = createAppPaths();
  logger.info({ userData: appPaths.userData }, 'product intelligence starting');

  const defaultSession = session.defaultSession;
  installCsp(defaultSession, buildContentSecurityPolicy({ devServerUrl }));
  installPermissionHandlers(defaultSession);
  installNavigationGuard(app, devServerUrl);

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
