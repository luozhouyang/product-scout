import path from 'node:path';

import { AppError } from '@product-intelligence/shared';

export const NATIVE_HOST_NAME = 'com.product_intelligence.host';
export const NATIVE_HOST_DESCRIPTION = 'Product Intelligence native messaging host';

export const NATIVE_HOST_BROWSERS = ['chrome', 'chromium', 'edge', 'brave'] as const;

export type NativeHostBrowser = (typeof NATIVE_HOST_BROWSERS)[number];

export interface NativeHostManifest {
  name: string;
  description: string;
  path: string;
  type: 'stdio';
  allowed_origins: string[];
}

export interface BuildNativeHostManifestOptions {
  /** Absolute path of the packaged native host executable. */
  hostPath: string;
  /** Chrome extension IDs (32 characters) allowed to connect. */
  extensionIds: readonly string[];
}

export interface ResolveNativeHostManifestPathOptions {
  browser: NativeHostBrowser;
  platform: NodeJS.Platform;
  home: string;
  env?: NodeJS.ProcessEnv;
}

const MACOS_BROWSER_DIRECTORIES: Record<NativeHostBrowser, readonly string[]> = {
  chrome: ['Library', 'Application Support', 'Google', 'Chrome'],
  chromium: ['Library', 'Application Support', 'Chromium'],
  edge: ['Library', 'Application Support', 'Microsoft Edge'],
  brave: ['Library', 'Application Support', 'BraveSoftware', 'Brave-Browser'],
};

const LINUX_BROWSER_DIRECTORIES: Record<NativeHostBrowser, readonly string[]> = {
  chrome: ['.config', 'google-chrome'],
  chromium: ['.config', 'chromium'],
  edge: ['.config', 'microsoft-edge'],
  brave: ['.config', 'BraveSoftware', 'Brave-Browser'],
};

const WINDOWS_REGISTRY_ROOTS: Record<NativeHostBrowser, readonly string[]> = {
  chrome: ['Software', 'Google', 'Chrome'],
  chromium: ['Software', 'Chromium'],
  edge: ['Software', 'Microsoft', 'Edge'],
  brave: ['Software', 'BraveSoftware', 'Brave-Browser'],
};

function pathApi(platform: NodeJS.Platform): typeof path.posix {
  return platform === 'win32' ? path.win32 : path.posix;
}

const EXTENSION_ID_PATTERN = /^[a-p]{32}$/u;

function normalizeExtensionId(value: string): string {
  return value
    .trim()
    .replace(/^chrome-extension:\/\//u, '')
    .replace(/\/+$/u, '');
}

/** Builds the manifest Chrome reads from the per-browser NativeMessagingHosts directory. */
export function buildNativeHostManifest(
  options: BuildNativeHostManifestOptions,
): NativeHostManifest {
  const hostPath = options.hostPath.trim();
  if (hostPath === '') {
    throw new AppError('INVALID_INPUT', 'Native host path is required');
  }
  if (!path.posix.isAbsolute(hostPath) && !path.win32.isAbsolute(hostPath)) {
    throw new AppError('INVALID_INPUT', 'Native host path must be absolute', {
      context: { hostPath },
    });
  }

  const extensionIds = [
    ...new Set(
      options.extensionIds
        .map(normalizeExtensionId)
        .filter((extensionId) => extensionId.length > 0),
    ),
  ];
  if (extensionIds.length === 0) {
    throw new AppError('INVALID_INPUT', 'At least one allowed extension id is required');
  }
  const invalidExtensionId = extensionIds.find(
    (extensionId) => !EXTENSION_ID_PATTERN.test(extensionId),
  );
  if (invalidExtensionId !== undefined) {
    throw new AppError('INVALID_INPUT', 'Extension id must be 32 characters in the a-p range', {
      context: { extensionId: invalidExtensionId },
    });
  }

  return {
    name: NATIVE_HOST_NAME,
    description: NATIVE_HOST_DESCRIPTION,
    path: hostPath,
    type: 'stdio',
    allowed_origins: extensionIds.map((extensionId) => `chrome-extension://${extensionId}/`),
  };
}

export function serializeNativeHostManifest(manifest: NativeHostManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Absolute manifest path for the given browser and platform. */
export function resolveNativeHostManifestPath(
  options: ResolveNativeHostManifestPathOptions,
): string {
  const p = pathApi(options.platform);
  const fileName = `${NATIVE_HOST_NAME}.json`;

  if (options.platform === 'darwin') {
    const directory = MACOS_BROWSER_DIRECTORIES[options.browser];
    return p.join(options.home, ...directory, 'NativeMessagingHosts', fileName);
  }

  if (options.platform === 'linux') {
    const directory = LINUX_BROWSER_DIRECTORIES[options.browser];
    return p.join(options.home, ...directory, 'NativeMessagingHosts', fileName);
  }

  if (options.platform === 'win32') {
    const localAppData = options.env?.LOCALAPPDATA;
    const base =
      localAppData !== undefined && localAppData.trim() !== ''
        ? localAppData
        : p.join(options.home, 'AppData', 'Local');
    // On Windows the manifest can live anywhere; the registry value points at it.
    return p.join(base, 'Product Intelligence', 'native-host', fileName);
  }

  throw new AppError(
    'INVALID_INPUT',
    `Unsupported platform for native host manifest: ${options.platform}`,
  );
}

/** HKCU registry key that points Chrome at the manifest (Windows only). */
export function nativeMessagingRegistryKey(browser: NativeHostBrowser): string {
  const root = WINDOWS_REGISTRY_ROOTS[browser];
  return ['HKCU', ...root, 'NativeMessagingHosts', NATIVE_HOST_NAME].join('\\');
}
