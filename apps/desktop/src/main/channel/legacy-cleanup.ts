import { execFile } from 'node:child_process';
import { rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const MANIFEST_NAME = 'com.product_intelligence.host.json';
const REGISTRY_HOST = 'com.product_intelligence.host';

const MACOS_BROWSERS = [
  ['Library', 'Application Support', 'Google', 'Chrome'],
  ['Library', 'Application Support', 'Chromium'],
  ['Library', 'Application Support', 'Microsoft Edge'],
  ['Library', 'Application Support', 'BraveSoftware', 'Brave-Browser'],
] as const;

const LINUX_BROWSERS = [
  ['.config', 'google-chrome'],
  ['.config', 'chromium'],
  ['.config', 'microsoft-edge'],
  ['.config', 'BraveSoftware', 'Brave-Browser'],
] as const;

const WINDOWS_REGISTRY_ROOTS = [
  ['Software', 'Google', 'Chrome'],
  ['Software', 'Chromium'],
  ['Software', 'Microsoft', 'Edge'],
  ['Software', 'BraveSoftware', 'Brave-Browser'],
] as const;

export interface LegacyCleanupOptions {
  userDataDir: string;
  platform?: NodeJS.Platform;
  home?: string;
  exec?: (file: string, args: string[]) => Promise<void>;
}

export interface LegacyCleanupResult {
  removedManifests: string[];
  removedUserData: boolean;
}

function defaultExec(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true }, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export async function cleanupLegacyNativeMessaging(
  options: LegacyCleanupOptions,
): Promise<LegacyCleanupResult> {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const exec = options.exec ?? defaultExec;
  const removedManifests: string[] = [];

  if (platform === 'win32') {
    for (const root of WINDOWS_REGISTRY_ROOTS) {
      const key = ['HKCU', ...root, 'NativeMessagingHosts', REGISTRY_HOST].join('\\');
      try {
        await exec('reg.exe', ['delete', key, '/f']);
      } catch {
        // Missing keys are fine.
      }
    }
  } else {
    const roots = platform === 'darwin' ? MACOS_BROWSERS : LINUX_BROWSERS;
    for (const root of roots) {
      const manifestPath = path.join(home, ...root, 'NativeMessagingHosts', MANIFEST_NAME);
      try {
        await stat(manifestPath);
      } catch {
        continue;
      }
      try {
        await rm(manifestPath, { force: true });
        removedManifests.push(manifestPath);
      } catch {
        // Permission errors are non-fatal; the next startup retries.
      }
    }
  }

  let removedUserData = false;
  try {
    await rm(path.join(options.userDataDir, 'native-host'), { recursive: true, force: true });
    removedUserData = true;
  } catch {
    removedUserData = false;
  }

  return { removedManifests, removedUserData };
}
