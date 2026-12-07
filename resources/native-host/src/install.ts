import { execFile } from 'node:child_process';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import { AppError } from '@product-intelligence/shared';

import {
  NATIVE_HOST_BROWSERS,
  buildNativeHostManifest,
  nativeMessagingRegistryKey,
  resolveNativeHostManifestPath,
  serializeNativeHostManifest,
  type NativeHostBrowser,
} from './manifest.ts';

export type ExecFn = (file: string, args: string[]) => Promise<void>;

/** Injectable filesystem write used by tests to avoid touching Windows paths. */
export type WriteManifestFn = (manifestPath: string, contents: string) => Promise<void>;

export interface InstallNativeHostOptions {
  /** Absolute path of the native host executable. */
  hostPath: string;
  extensionIds: readonly string[];
  browsers?: readonly NativeHostBrowser[];
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
  /** Injectable for tests; never invoked on macOS/Linux. */
  exec?: ExecFn;
  /** Injectable manifest writer; defaults to mkdir + writeFile. */
  writeManifest?: WriteManifestFn;
}

export interface InstalledNativeHostManifest {
  browser: NativeHostBrowser;
  manifestPath: string;
  registryKey?: string;
}

export interface InstallNativeHostResult {
  manifests: InstalledNativeHostManifest[];
}

const defaultExec: ExecFn = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true }, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

const defaultWriteManifest: WriteManifestFn = async (manifestPath, contents) => {
  await mkdir(path.dirname(manifestPath), { recursive: true, mode: 0o755 });
  await writeFile(manifestPath, contents, { mode: 0o644 });
  await chmod(manifestPath, 0o644);
};

/**
 * Writes the native messaging manifest for every requested browser and, on
 * Windows, registers its path in HKCU. All filesystem and registry effects
 * are parameterized so tests never touch the real registry.
 */
export async function installNativeHost(
  options: InstallNativeHostOptions,
): Promise<InstallNativeHostResult> {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;
  const browsers = options.browsers ?? NATIVE_HOST_BROWSERS;
  const exec = options.exec ?? defaultExec;
  const writeManifest = options.writeManifest ?? defaultWriteManifest;

  const manifest = buildNativeHostManifest({
    hostPath: options.hostPath,
    extensionIds: options.extensionIds,
  });
  const contents = serializeNativeHostManifest(manifest);
  const installed: InstalledNativeHostManifest[] = [];

  for (const browser of browsers) {
    const manifestPath = resolveNativeHostManifestPath({ browser, platform, home, env });
    await writeManifest(manifestPath, contents);

    if (platform === 'win32') {
      const registryKey = nativeMessagingRegistryKey(browser);
      await exec('reg.exe', ['add', registryKey, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f']);
      installed.push({ browser, manifestPath, registryKey });
    } else {
      installed.push({ browser, manifestPath });
    }
  }

  return { manifests: installed };
}

/** Removes the manifest files and Windows registry entries written earlier. */
export async function uninstallNativeHost(
  options: Omit<InstallNativeHostOptions, 'hostPath' | 'extensionIds'>,
): Promise<{ removed: string[] }> {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;
  const browsers = options.browsers ?? NATIVE_HOST_BROWSERS;
  const exec = options.exec ?? defaultExec;
  const removed: string[] = [];
  const requested = [...new Set(browsers)];

  if (platform === 'win32') {
    // Every browser points at the same manifest file through its own HKCU
    // key. Remove only the requested keys, then delete the shared manifest
    // only when no other browser registration remains.
    for (const browser of requested) {
      const registryKey = nativeMessagingRegistryKey(browser);
      try {
        await exec('reg.exe', ['delete', registryKey, '/f']);
      } catch {
        // Missing keys are fine during uninstall.
      }
    }

    const manifestPath = resolveNativeHostManifestPath({
      browser: requested[0] ?? 'chrome',
      platform,
      home,
      env,
    });
    const remaining = NATIVE_HOST_BROWSERS.filter((browser) => !requested.includes(browser));
    let anyRegistered = false;
    for (const browser of remaining) {
      try {
        await exec('reg.exe', ['query', nativeMessagingRegistryKey(browser)]);
        anyRegistered = true;
      } catch {
        // reg.exe exits non-zero when the key does not exist.
      }
    }

    if (!anyRegistered) {
      await rm(manifestPath, { force: true });
      removed.push(manifestPath);
    }
    return { removed };
  }

  for (const browser of requested) {
    const manifestPath = resolveNativeHostManifestPath({ browser, platform, home, env });
    try {
      await rm(manifestPath, { force: true });
      removed.push(manifestPath);
    } catch (error) {
      throw new AppError('INTERNAL_ERROR', `Failed to remove ${manifestPath}`, { cause: error });
    }
  }

  return { removed };
}
