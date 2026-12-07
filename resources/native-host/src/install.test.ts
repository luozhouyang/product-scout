import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { NATIVE_HOST_NAME } from './manifest.ts';
import { installNativeHost, uninstallNativeHost, type ExecFn } from './install.ts';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';

const temporaryDirectories: string[] = [];

async function makeHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'pi-native-host-'));
  temporaryDirectories.push(home);
  return home;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('installNativeHost', () => {
  it('writes manifests for every supported macOS browser', async () => {
    const home = await makeHome();
    const hostPath = join(home, 'native-host');

    const result = await installNativeHost({
      hostPath,
      extensionIds: [EXTENSION_ID],
      platform: 'darwin',
      home,
    });

    expect(result.manifests.map((manifest) => manifest.browser)).toEqual([
      'chrome',
      'chromium',
      'edge',
      'brave',
    ]);

    const chromeManifest = result.manifests.find((manifest) => manifest.browser === 'chrome');
    expect(chromeManifest?.manifestPath).toBe(
      join(
        home,
        'Library/Application Support/Google/Chrome/NativeMessagingHosts',
        `${NATIVE_HOST_NAME}.json`,
      ),
    );

    const contents = JSON.parse(await readFile(chromeManifest!.manifestPath, 'utf8')) as {
      name: string;
      path: string;
      type: string;
      allowed_origins: string[];
    };
    expect(contents).toMatchObject({
      name: NATIVE_HOST_NAME,
      path: hostPath,
      type: 'stdio',
      allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
    });
  });

  it('writes manifests for selected Linux browsers only', async () => {
    const home = await makeHome();
    const result = await installNativeHost({
      hostPath: join(home, 'native-host'),
      extensionIds: [EXTENSION_ID],
      platform: 'linux',
      home,
      browsers: ['chrome', 'brave'],
    });

    expect(result.manifests).toHaveLength(2);
    expect(result.manifests[0]?.manifestPath).toBe(
      join(home, '.config/google-chrome/NativeMessagingHosts', `${NATIVE_HOST_NAME}.json`),
    );
    expect(result.manifests[1]?.manifestPath).toBe(
      join(
        home,
        '.config/BraveSoftware/Brave-Browser/NativeMessagingHosts',
        `${NATIVE_HOST_NAME}.json`,
      ),
    );
  });

  it('keeps the shared Windows manifest until the last browser key is removed', async () => {
    const home = await makeHome();
    const localAppData = join(home, 'AppData', 'Local');
    const commands: Array<{ file: string; args: string[] }> = [];
    const registered = new Set(['chrome', 'edge']);
    const browserForKey = (key: string): string =>
      key.includes('Google') ? 'chrome' : key.includes('Edge') ? 'edge' : 'other';

    const exec: ExecFn = async (file, args) => {
      commands.push({ file, args });
      const action = args[0];
      const key = args[1] ?? '';
      const browser = browserForKey(key);
      if (action === 'add') {
        registered.add(browser);
        return;
      }
      if (action === 'delete') {
        registered.delete(browser);
        return;
      }
      if (action === 'query' && !registered.has(browser)) {
        throw new Error('registry key not found');
      }
    };

    const installed = await installNativeHost({
      hostPath: join(home, 'native-host.exe'),
      extensionIds: [EXTENSION_ID],
      platform: 'win32',
      home,
      env: { LOCALAPPDATA: localAppData },
      browsers: ['chrome', 'edge'],
      exec,
    });
    const manifestPath = installed.manifests[0]!.manifestPath;

    const first = await uninstallNativeHost({
      platform: 'win32',
      home,
      env: { LOCALAPPDATA: localAppData },
      browsers: ['chrome'],
      exec,
    });
    expect(first.removed).toEqual([]);
    await expect(readFile(manifestPath, 'utf8')).resolves.toContain(NATIVE_HOST_NAME);

    const last = await uninstallNativeHost({
      platform: 'win32',
      home,
      env: { LOCALAPPDATA: localAppData },
      browsers: ['edge'],
      exec,
    });
    expect(last.removed).toEqual([manifestPath]);
    await expect(readFile(manifestPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

    expect(commands.some((command) => command.args[0] === 'query')).toBe(true);
    expect(commands.filter((command) => command.args[0] === 'delete')).toHaveLength(2);
  });

  it('registers Windows manifests through an injected reg.exe', async () => {
    const home = await makeHome();
    const localAppData = join(home, 'AppData', 'Local');
    const commands: Array<{ file: string; args: string[] }> = [];
    const exec: ExecFn = async (file, args) => {
      commands.push({ file, args });
    };

    const result = await installNativeHost({
      hostPath: join(home, 'native-host.exe'),
      extensionIds: [EXTENSION_ID],
      platform: 'win32',
      home,
      env: { LOCALAPPDATA: localAppData },
      browsers: ['chrome', 'edge'],
      exec,
      writeManifest: async () => undefined,
    });

    expect(result.manifests.map((manifest) => manifest.browser)).toEqual(['chrome', 'edge']);
    expect(commands).toHaveLength(2);
    expect(commands[0]?.file).toBe('reg.exe');
    expect(commands[0]?.args).toEqual([
      'add',
      `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      result.manifests[0]!.manifestPath,
      '/f',
    ]);
    expect(commands[1]?.args[1]).toBe(
      `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
    );
  });
});
