import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DesktopExtensionService,
  detectNativeHostBrowsers,
  installNativeHostForBrowser,
  resolveDevelopmentNativeHostPath,
  resolvePackagedNativeHostPath,
  uninstallNativeHostForBrowser,
} from './host-installer.ts';

const EXTENSION_ID = 'a'.repeat(32);

describe('resolvePackagedNativeHostPath', () => {
  it('matches the names emitted by pkg for every platform', () => {
    const resourcesPath = '/Applications/Product Intelligence.app/Contents/Resources';

    expect(resolvePackagedNativeHostPath({ resourcesPath, platform: 'darwin', arch: 'x64' })).toBe(
      path.join(resourcesPath, 'native-host', 'native-host-macos-x64'),
    );
    expect(
      resolvePackagedNativeHostPath({ resourcesPath, platform: 'darwin', arch: 'arm64' }),
    ).toBe(path.join(resourcesPath, 'native-host', 'native-host-macos-arm64'));
    expect(resolvePackagedNativeHostPath({ resourcesPath, platform: 'linux', arch: 'x64' })).toBe(
      path.join(resourcesPath, 'native-host', 'native-host-linux-x64'),
    );
    expect(resolvePackagedNativeHostPath({ resourcesPath, platform: 'win32', arch: 'x64' })).toBe(
      path.join(resourcesPath, 'native-host', 'native-host-win-x64.exe'),
    );
  });

  it('rejects unsupported platforms', () => {
    expect(() =>
      resolvePackagedNativeHostPath({ resourcesPath: '/tmp', platform: 'aix', arch: 'x64' }),
    ).toThrow('Unsupported platform');
  });
});

describe('resolveDevelopmentNativeHostPath', () => {
  it('points at the pkg output under the repo resources folder', () => {
    const appPath = path.join('/repo', 'apps', 'desktop');

    expect(resolveDevelopmentNativeHostPath({ appPath, platform: 'darwin', arch: 'arm64' })).toBe(
      path.join('/repo', 'resources', 'native-host', 'dist', 'native-host-macos-arm64'),
    );
    expect(resolveDevelopmentNativeHostPath({ appPath, platform: 'win32', arch: 'x64' })).toBe(
      path.join('/repo', 'resources', 'native-host', 'dist', 'native-host-win-x64.exe'),
    );
  });
});

describe('browser detection and per-browser installation', () => {
  let root: string;
  let home: string;
  let userDataDir: string;
  let resourcesPath: string;
  let hostPath: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'native-host-installer-'));
    home = path.join(root, 'home');
    userDataDir = path.join(root, 'user-data');
    resourcesPath = path.join(root, 'resources');
    hostPath = path.join(resourcesPath, 'native-host', 'native-host-macos-arm64');

    await mkdir(path.dirname(hostPath), { recursive: true });
    await writeFile(hostPath, '#!/bin/sh\n', { mode: 0o755 });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function createBrowserProfile(browser: string): Promise<void> {
    const directories: Record<string, string> = {
      chrome: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome'),
      chromium: path.join(home, 'Library', 'Application Support', 'Chromium'),
      edge: path.join(home, 'Library', 'Application Support', 'Microsoft Edge'),
      brave: path.join(home, 'Library', 'Application Support', 'BraveSoftware', 'Brave-Browser'),
    };
    const directory = directories[browser];
    if (directory === undefined) {
      throw new Error(`unknown browser ${browser}`);
    }
    await mkdir(directory, { recursive: true });
  }

  it('detects the browser profiles that exist for the current user', async () => {
    await createBrowserProfile('chrome');
    await createBrowserProfile('brave');

    const browsers = await detectNativeHostBrowsers({
      platform: 'darwin',
      home,
      env: {},
    });

    expect(browsers.map((browser) => [browser.browser, browser.detected])).toEqual([
      ['chrome', true],
      ['chromium', false],
      ['edge', false],
      ['brave', true],
    ]);
    expect(browsers[0]?.installed).toBe(false);
  });

  it('installs the host for one detected browser only', async () => {
    await createBrowserProfile('chrome');

    const result = await installNativeHostForBrowser({
      browser: 'chrome',
      extensionIds: [EXTENSION_ID],
      userDataDir,
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      token: 'f'.repeat(64),
    });

    expect(result.browser).toBe('chrome');
    expect(result.manifestPath).toBe(
      path.join(
        home,
        'Library',
        'Application Support',
        'Google',
        'Chrome',
        'NativeMessagingHosts',
        'com.product_intelligence.host.json',
      ),
    );
    expect(result.configPath).toBe(path.join(userDataDir, 'native-host', 'config.json'));

    const manifest = JSON.parse(await readFile(result.manifestPath, 'utf8')) as {
      path: string;
      allowed_origins: string[];
    };
    expect(manifest.path).toBe(hostPath);
    expect(manifest.allowed_origins).toEqual([`chrome-extension://${EXTENSION_ID}/`]);

    const config = JSON.parse(await readFile(result.configPath, 'utf8')) as {
      token: string;
      socketPath: string;
    };
    expect(config.token).toBe('f'.repeat(64));
    expect(config.socketPath.length).toBeGreaterThan(0);

    const uninstalled = await uninstallNativeHostForBrowser({
      browser: 'chrome',
      userDataDir,
      platform: 'darwin',
      home,
      env: {},
    });
    expect(uninstalled.removedManifests).toEqual([result.manifestPath]);
    expect(uninstalled.configRemoved).toBe(true);
    await expect(readFile(result.manifestPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(result.configPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('surfaces permission errors instead of reporting a missing browser', async () => {
    const lockedHome = path.join(root, 'locked-home');
    const configDir = path.join(lockedHome, '.config');
    await mkdir(path.join(configDir, 'google-chrome'), { recursive: true });
    await chmod(configDir, 0o000);

    try {
      await expect(
        detectNativeHostBrowsers({ platform: 'linux', home: lockedHome, env: {} }),
      ).rejects.toThrow('Permission denied');
    } finally {
      await chmod(configDir, 0o700);
    }
  });

  it('reports an honest error when no matching browser profile exists', async () => {
    await expect(
      installNativeHostForBrowser({
        browser: 'chrome',
        extensionIds: [EXTENSION_ID],
        userDataDir,
        resourcesPath,
        platform: 'darwin',
        arch: 'arm64',
        home,
        env: {},
      }),
    ).rejects.toThrow('No chrome browser profile was found');
  });

  it('reports an extension id mismatch instead of writing a manifest', async () => {
    await createBrowserProfile('chrome');

    await expect(
      installNativeHostForBrowser({
        browser: 'chrome',
        extensionIds: ['z'.repeat(32)],
        userDataDir,
        resourcesPath,
        platform: 'darwin',
        arch: 'arm64',
        home,
        env: {},
      }),
    ).rejects.toThrow('Extension ID mismatch');
  });

  it('reports permission denied when the browser directory is not writable', async () => {
    await createBrowserProfile('chrome');
    const chromeProfile = path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
    await chmod(chromeProfile, 0o555);

    try {
      await expect(
        installNativeHostForBrowser({
          browser: 'chrome',
          extensionIds: [EXTENSION_ID],
          userDataDir,
          resourcesPath,
          platform: 'darwin',
          arch: 'arm64',
          home,
          env: {},
        }),
      ).rejects.toThrow('Permission denied');
    } finally {
      await chmod(chromeProfile, 0o755);
    }
  });

  it('reports a missing native host binary', async () => {
    await createBrowserProfile('chrome');
    await rm(hostPath);

    await expect(
      installNativeHostForBrowser({
        browser: 'chrome',
        extensionIds: [EXTENSION_ID],
        userDataDir,
        resourcesPath,
        platform: 'darwin',
        arch: 'arm64',
        home,
        env: {},
      }),
    ).rejects.toThrow('Native host binary not found');
  });
});

describe('DesktopExtensionService', () => {
  let root: string;
  let home: string;
  let resourcesPath: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'extension-service-'));
    home = path.join(root, 'home');
    resourcesPath = path.join(root, 'resources');
    await mkdir(path.join(home, 'Library', 'Application Support', 'Google', 'Chrome'), {
      recursive: true,
    });
    const hostPath = path.join(resourcesPath, 'native-host', 'native-host-macos-arm64');
    await mkdir(path.dirname(hostPath), { recursive: true });
    await writeFile(hostPath, '#!/bin/sh\n', { mode: 0o755 });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('combines manifest detection with the live connection status', async () => {
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: true, connectionCount: 2 }),
    });

    const before = await service.getStatus();
    expect(before).toMatchObject({
      installed: false,
      connected: true,
      browser: 'chrome',
      extensionId: EXTENSION_ID,
      browsers: [
        { browser: 'chrome', detected: true, installed: false },
        { browser: 'chromium', detected: false, installed: false },
        { browser: 'edge', detected: false, installed: false },
        { browser: 'brave', detected: false, installed: false },
      ],
    });

    const installed = await service.installNativeHost({ browser: 'chrome' });
    expect(installed.installed).toBe(true);
    expect(installed.manifestPath).toContain('com.product_intelligence.host.json');

    const after = await service.getStatus();
    expect(after).toMatchObject({
      installed: true,
      connected: true,
      browser: 'chrome',
      extensionId: EXTENSION_ID,
    });
    expect(after.browsers?.find((browser) => browser.browser === 'chrome')?.installed).toBe(true);
  });

  it('reuses the live native-host token instead of rotating it', async () => {
    const liveSocketPath = path.join(root, 'user-data', 'native-host', 'native.sock');
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: true, connectionCount: 1 }),
      nativeHostConfig: async () => ({
        socketPath: liveSocketPath,
        token: 'live-token'.padEnd(64, '0'),
        protocolVersion: 1,
      }),
    });

    const installed = await service.installNativeHost({ browser: 'chrome' });
    const config = JSON.parse(
      await readFile(path.join(root, 'user-data', 'native-host', 'config.json'), 'utf8'),
    ) as { token: string; socketPath: string };

    expect(config.token).toBe('live-token'.padEnd(64, '0'));
    expect(config.socketPath).toBe(liveSocketPath);
    expect(installed.socketPath).toBe(liveSocketPath);
  });

  it('reuses the live token after uninstall-all and reinstall', async () => {
    const liveSocketPath = path.join(root, 'user-data', 'native-host', 'native.sock');
    const liveConfig = {
      socketPath: liveSocketPath,
      token: 'stable-token'.padEnd(64, '1'),
      protocolVersion: 1,
    };
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: true, connectionCount: 1 }),
      nativeHostConfig: async () => liveConfig,
    });

    await service.installNativeHost({ browser: 'chrome' });
    const removed = await service.uninstallNativeHost({ browser: 'chrome' });
    expect(removed.configRemoved).toBe(true);

    await service.installNativeHost({ browser: 'chrome' });
    const config = JSON.parse(
      await readFile(path.join(root, 'user-data', 'native-host', 'config.json'), 'utf8'),
    ) as { token: string };
    expect(config.token).toBe(liveConfig.token);
  });

  it('persists and reuses the extension id for packaged installs', async () => {
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    await service.setExtensionId({ extensionId: EXTENSION_ID });
    await expect(service.installNativeHost({ browser: 'chrome' })).resolves.toMatchObject({
      installed: true,
    });
    await expect(service.getStatus()).resolves.toMatchObject({ extensionId: EXTENSION_ID });
  });

  it('uses PI_EXTENSION_ID when the caller does not inject ids', async () => {
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: { PI_EXTENSION_ID: EXTENSION_ID },
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    await expect(service.installNativeHost({ browser: 'chrome' })).resolves.toMatchObject({
      installed: true,
    });
  });

  it('fails honestly when no extension id is configured', async () => {
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    await expect(service.installNativeHost({ browser: 'chrome' })).rejects.toThrow(
      'Extension ID is not configured',
    );
  });

  it('keeps the shared config until the last browser manifest is removed', async () => {
    await mkdir(
      path.join(home, 'Library', 'Application Support', 'BraveSoftware', 'Brave-Browser'),
      {
        recursive: true,
      },
    );
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    const chrome = await service.installNativeHost({ browser: 'chrome' });
    await service.installNativeHost({ browser: 'brave' });
    const configPath = path.join(root, 'user-data', 'native-host', 'config.json');

    const chromeRemoved = await service.uninstallNativeHost({ browser: 'chrome' });
    expect(chromeRemoved).toEqual({
      removed: true,
      manifestPath: chrome.manifestPath,
      configRemoved: false,
    });
    await expect(readFile(configPath, 'utf8')).resolves.toContain('token');

    const braveRemoved = await service.uninstallNativeHost({ browser: 'brave' });
    expect(braveRemoved.configRemoved).toBe(true);
    await expect(readFile(configPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('surfaces permission denied when uninstall cannot remove the manifest', async () => {
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    await service.installNativeHost({ browser: 'chrome' });
    const hostsDir = path.join(
      home,
      'Library',
      'Application Support',
      'Google',
      'Chrome',
      'NativeMessagingHosts',
    );
    await chmod(hostsDir, 0o555);

    try {
      await expect(service.uninstallNativeHost({ browser: 'chrome' })).rejects.toThrow(
        'Permission denied',
      );
    } finally {
      await chmod(hostsDir, 0o755);
    }
  });

  it('reports an already-uninstalled browser as not removed', async () => {
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    await expect(service.uninstallNativeHost({ browser: 'chromium' })).resolves.toMatchObject({
      removed: false,
      configRemoved: false,
    });
  });

  it('lets force bypass profile detection for tests and custom installs', async () => {
    await rm(path.join(home, 'Library'), { recursive: true, force: true });
    const service = new DesktopExtensionService({
      userDataDir: path.join(root, 'user-data'),
      resourcesPath,
      platform: 'darwin',
      arch: 'arm64',
      home,
      env: {},
      extensionIds: [EXTENSION_ID],
      connectionStatus: () => ({ connected: false, connectionCount: 0 }),
    });

    await expect(
      service.installNativeHost({ browser: 'chrome', force: true }),
    ).resolves.toMatchObject({ installed: true });
  });
});
