import type { App } from 'electron';

/**
 * The renderer may only navigate inside the bundled file page or the configured
 * development server. Everything else must be blocked.
 */
export function isAllowedNavigation(targetUrl: string, devServerUrl?: string): boolean {
  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return false;
  }

  if (target.protocol === 'file:') {
    return true;
  }

  if (!devServerUrl) {
    return false;
  }

  try {
    return target.origin === new URL(devServerUrl).origin;
  } catch {
    return false;
  }
}

export function installNavigationGuard(app: App, devServerUrl?: string): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, navigationUrl) => {
      if (!isAllowedNavigation(navigationUrl, devServerUrl)) {
        event.preventDefault();
      }
    });

    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
