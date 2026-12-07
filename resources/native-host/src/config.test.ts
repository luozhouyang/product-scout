import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  createNativeHostConfig,
  readNativeHostConfig,
  resolveConfigPath,
  resolveSocketPath,
  resolveUserDataDir,
  writeNativeHostConfig,
} from './config.ts';

const temporaryDirectories: string[] = [];

async function makeDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pi-config-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('native host config', () => {
  it('resolves the per-user data directory per platform', () => {
    expect(resolveUserDataDir({ platform: 'darwin', home: '/Users/tester', env: {} })).toBe(
      '/Users/tester/Library/Application Support/Product Intelligence',
    );
    expect(resolveUserDataDir({ platform: 'linux', home: '/home/tester', env: {} })).toBe(
      '/home/tester/.config/Product Intelligence',
    );
    expect(
      resolveUserDataDir({
        platform: 'linux',
        home: '/home/tester',
        env: { XDG_CONFIG_HOME: '/home/tester/.config-custom' },
      }),
    ).toBe('/home/tester/.config-custom/Product Intelligence');
    expect(
      resolveUserDataDir({
        platform: 'win32',
        home: 'C:\\Users\\tester',
        env: { APPDATA: 'C:\\Users\\tester\\AppData\\Roaming' },
      }),
    ).toBe('C:\\Users\\tester\\AppData\\Roaming\\Product Intelligence');
  });

  it('honors PI_USER_DATA_DIR only in development/test environments', () => {
    const override = '/tmp/pi-override';
    expect(
      resolveUserDataDir({
        platform: 'darwin',
        home: '/Users/tester',
        env: { NODE_ENV: 'test', PI_USER_DATA_DIR: override },
      }),
    ).toBe(override);
    expect(
      resolveUserDataDir({
        platform: 'darwin',
        home: '/Users/tester',
        env: {
          NODE_ENV: 'production',
          PI_USER_DATA_DIR: override,
          PI_ALLOW_USER_DATA_DIR_OVERRIDE: '1',
        },
      }),
    ).toBe(override);
    expect(
      resolveUserDataDir({
        platform: 'darwin',
        home: '/Users/tester',
        env: { NODE_ENV: 'production', PI_USER_DATA_DIR: override },
      }),
    ).toBe('/Users/tester/Library/Application Support/Product Intelligence');
  });

  it('keeps the config path inside userData', () => {
    expect(resolveConfigPath({ platform: 'linux', home: '/home/tester', env: {} })).toBe(
      '/home/tester/.config/Product Intelligence/native-host/config.json',
    );
  });

  it('generates a 32-byte token and a protocol version', () => {
    const config = createNativeHostConfig({
      platform: 'linux',
      home: '/home/tester',
      env: {},
    });
    expect(config.token).toMatch(/^[0-9a-f]{64}$/);
    expect(config.protocolVersion).toBe(1);
    expect(config.socketPath).toBe(
      '/home/tester/.config/Product Intelligence/native-host/native.sock',
    );
  });

  it('falls back to a per-uid tmpdir for long macOS socket paths', () => {
    const socketPath = resolveSocketPath({
      platform: 'darwin',
      userDataDir: `/tmp/${'a'.repeat(120)}`,
      tmpDir: '/tmp/pi-tmp',
      uid: 501,
      env: {},
    });
    expect(socketPath).toBe('/tmp/pi-tmp/product-intelligence-501/native.sock');
  });

  it('uses a stable hashed named pipe on Windows', () => {
    const options = {
      platform: 'win32' as const,
      userDataDir: 'C:\\Users\\tester\\AppData\\Roaming\\Product Intelligence',
      env: { USERNAME: 'tester' },
    };
    const first = resolveSocketPath(options);
    expect(first).toBe(resolveSocketPath(options));
    expect(first).toMatch(/^\\\\\.\\pipe\\product-intelligence-[0-9a-f]{16}$/u);
  });

  it('writes config with 0600 in a 0700 directory and reads it back', async () => {
    const directory = await makeDirectory();
    const configPath = join(directory, 'native-host', 'config.json');
    const config = createNativeHostConfig({
      socketPath: join(directory, 'native-host', 'native.sock'),
      token: 'b'.repeat(64),
    });

    await writeNativeHostConfig(config, { configPath });

    expect((await stat(configPath)).mode & 0o777).toBe(0o600);
    expect((await stat(join(directory, 'native-host'))).mode & 0o777).toBe(0o700);
    expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual(config);
    await expect(readNativeHostConfig({ configPath })).resolves.toEqual({ config, configPath });
  });

  it('reports a missing config as INVALID_DATA', async () => {
    await expect(
      readNativeHostConfig({ configPath: join(tmpdir(), 'pi-does-not-exist', 'config.json') }),
    ).rejects.toMatchObject({ code: 'INVALID_DATA' });
  });
});
