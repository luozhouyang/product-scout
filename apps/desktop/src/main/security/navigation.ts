import type { App } from 'electron';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The renderer may only navigate inside the bundled renderer directory or the
 * configured development server. Everything else must be blocked.
 */
export function isAllowedNavigation(
  targetUrl: string,
  devServerUrl?: string,
  rendererRoot?: string,
): boolean {
  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return false;
  }

  if (target.protocol === 'file:') {
    if (!rendererRoot) {
      return true;
    }

    let targetPath: string;
    try {
      targetPath = fileURLToPath(target);
    } catch {
      return false;
    }

    const relativePath = relative(resolve(rendererRoot), resolve(targetPath));
    return relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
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

export function installNavigationGuard(
  app: App,
  devServerUrl?: string,
  rendererRoot?: string,
): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, navigationUrl) => {
      if (!isAllowedNavigation(navigationUrl, devServerUrl, rendererRoot)) {
        event.preventDefault();
      }
    });

    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
