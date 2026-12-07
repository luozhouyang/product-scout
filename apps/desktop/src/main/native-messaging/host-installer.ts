import { access } from 'node:fs/promises';
import path from 'node:path';

import type { NativeHostConfig } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import { createToken } from './token-store.ts';
import {
  createNativeHostConfig,
  installNativeHost as installNativeHostManifests,
  writeNativeHostConfig,
  type ExecFn,
  type InstalledNativeHostManifest,
  type NativeHostBrowser,
} from './wire.ts';

export interface ResolvePackagedNativeHostPathOptions {
  /** `process.resourcesPath` in a packaged Electron app. */
  resourcesPath: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
}

export interface InstallNativeHostFromResourcesOptions {
  resourcesPath?: string;
  /** Explicit binary path, bypassing the packaged naming convention. */
  hostPath?: string;
  extensionIds: readonly string[];
  userDataDir?: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  home?: string;
  env?: NodeJS.ProcessEnv;
  browsers?: readonly NativeHostBrowser[];
  exec?: ExecFn;
  /** Fixed token for tests; a fresh 32-byte token is generated otherwise. */
  token?: string;
}

export interface NativeHostInstallation {
  hostPath: string;
  configPath: string;
  config: NativeHostConfig;
  manifests: InstalledNativeHostManifest[];
}

function platformTag(platform: NodeJS.Platform): 'macos' | 'win' | 'linux' {
  if (platform === 'darwin') {
    return 'macos';
  }
  if (platform === 'win32') {
    return 'win';
  }
  if (platform === 'linux') {
    return 'linux';
  }
  throw new AppError('INVALID_INPUT', `Unsupported platform for native host: ${platform}`);
}

/** `resources/native-host/native-host-<platform>-<arch>[.exe]`. */
export function resolvePackagedNativeHostPath(
  options: ResolvePackagedNativeHostPathOptions,
): string {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  // pkg names macOS outputs `macos`, not the Node `darwin` platform string.
  const executable = `native-host-${platformTag(platform)}-${arch}${
    platform === 'win32' ? '.exe' : ''
  }`;
  return path.join(options.resourcesPath, 'native-host', executable);
}

/**
 * Resolves the packaged binary, writes the token/config pair (0600) and
 * installs the browser manifest(s). The extension ID is supplied by the
 * caller because it is only known after the extension is loaded/built.
 */
export async function installNativeHostFromResources(
  options: InstallNativeHostFromResourcesOptions,
): Promise<NativeHostInstallation> {
  const platform = options.platform ?? process.platform;
  const hostPath =
    options.hostPath ??
    (options.resourcesPath === undefined
      ? undefined
      : resolvePackagedNativeHostPath({
          resourcesPath: options.resourcesPath,
          platform,
          ...(options.arch === undefined ? {} : { arch: options.arch }),
        }));

  if (hostPath === undefined) {
    throw new AppError('INVALID_INPUT', 'Either resourcesPath or hostPath is required');
  }

  try {
    await access(hostPath);
  } catch (error) {
    throw new AppError('INTERNAL_ERROR', `Native host binary not found at ${hostPath}`, {
      cause: error,
      context: { hostPath },
    });
  }

  const configOptions = {
    ...(options.userDataDir === undefined ? {} : { userDataDir: options.userDataDir }),
    platform,
    ...(options.home === undefined ? {} : { home: options.home }),
    ...(options.env === undefined ? {} : { env: options.env }),
  };
  const config = createNativeHostConfig({
    ...configOptions,
    token: options.token ?? createToken(),
  });
  const configPath = await writeNativeHostConfig(config, configOptions);

  const installed = await installNativeHostManifests({
    hostPath,
    extensionIds: options.extensionIds,
    platform,
    ...(options.browsers === undefined ? {} : { browsers: options.browsers }),
    ...(options.home === undefined ? {} : { home: options.home }),
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.exec === undefined ? {} : { exec: options.exec }),
  });

  return {
    hostPath,
    configPath,
    config,
    manifests: installed.manifests,
  };
}
