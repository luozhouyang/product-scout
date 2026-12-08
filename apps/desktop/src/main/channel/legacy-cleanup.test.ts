import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanupLegacyNativeMessaging } from './legacy-cleanup.ts';

let root: string | undefined;

afterEach(async () => {
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true });
    root = undefined;
  }
});

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

describe('cleanupLegacyNativeMessaging', () => {
  it('removes macOS manifests and the old native-host directory', async () => {
    root = await mkdtemp(path.join(tmpdir(), 'pi-legacy-cleanup-'));
    const home = path.join(root, 'home');
    const userDataDir = path.join(root, 'user-data');
    const manifest = path.join(
      home,
      'Library',
      'Application Support',
      'Google',
      'Chrome',
      'NativeMessagingHosts',
      'com.product_intelligence.host.json',
    );
    const oldConfig = path.join(userDataDir, 'native-host', 'config.json');
    await mkdir(path.dirname(manifest), { recursive: true });
    await mkdir(path.dirname(oldConfig), { recursive: true });
    await writeFile(manifest, '{}');
    await writeFile(oldConfig, '{}');

    const result = await cleanupLegacyNativeMessaging({
      platform: 'darwin',
      home,
      userDataDir,
    });

    expect(result.removedManifests).toEqual([manifest]);
    await expect(exists(manifest)).resolves.toBe(false);
    await expect(exists(path.join(userDataDir, 'native-host'))).resolves.toBe(false);
  });

  it('removes Windows registry keys for every browser', async () => {
    root = await mkdtemp(path.join(tmpdir(), 'pi-legacy-cleanup-win-'));
    const exec = vi.fn(async () => undefined);

    const result = await cleanupLegacyNativeMessaging({
      platform: 'win32',
      home: path.join(root, 'home'),
      userDataDir: path.join(root, 'user-data'),
      exec,
    });

    expect(result.removedManifests).toEqual([]);
    expect(exec).toHaveBeenCalledTimes(4);
    expect(exec).toHaveBeenCalledWith('reg.exe', [
      'delete',
      'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.product_intelligence.host',
      '/f',
    ]);
  });
});
