import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import path from 'node:path';

import { NativeHostConfigSchema, type NativeHostConfig } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

export const PI_USER_DATA_DIR_ENV = 'PI_USER_DATA_DIR';
export const NATIVE_HOST_CONFIG_RELATIVE_PATH = path.join('native-host', 'config.json');
export const NATIVE_HOST_PROTOCOL_VERSION = 1;

/** macOS rejects Unix socket paths at/over this byte length. */
const MACOS_UNIX_SOCKET_MAX_BYTES = 104;

export interface UserDataDirOptions {
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export interface SocketPathOptions extends UserDataDirOptions {
  userDataDir?: string;
  uid?: number;
  tmpDir?: string;
}

export interface NativeHostConfigOptions extends UserDataDirOptions {
  userDataDir?: string;
  configPath?: string;
  socketPath?: string;
  token?: string;
  protocolVersion?: number;
}

function pathApi(platform: NodeJS.Platform): typeof path.posix {
  return platform === 'win32' ? path.win32 : path.posix;
}

/** Resolves the per-user application data directory for the host config. */
export function resolveUserDataDir(options: UserDataDirOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();

  const override = env[PI_USER_DATA_DIR_ENV];
  const overrideAllowed =
    env.NODE_ENV === 'test' ||
    env.NODE_ENV === 'development' ||
    env['PI_ALLOW_USER_DATA_DIR_OVERRIDE'] === '1';
  if (overrideAllowed && override !== undefined && override.trim() !== '') {
    return path.resolve(override);
  }

  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Product Intelligence');
  }

  if (platform === 'win32') {
    const p = pathApi(platform);
    const appData = env.APPDATA;
    const base =
      appData !== undefined && appData.trim() !== '' ? appData : p.join(home, 'AppData', 'Roaming');
    return p.join(base, 'Product Intelligence');
  }

  if (platform === 'linux') {
    const xdgConfigHome = env.XDG_CONFIG_HOME;
    const base =
      xdgConfigHome !== undefined && xdgConfigHome.trim() !== ''
        ? xdgConfigHome
        : path.join(home, '.config');
    return path.join(base, 'Product Intelligence');
  }

  throw new AppError('INVALID_INPUT', `Unsupported platform for native host: ${platform}`);
}

/** `~userData/native-host/config.json`, overridable for tests. */
export function resolveConfigPath(options: UserDataDirOptions = {}): string {
  const userDataDir = resolveUserDataDir(options);
  const platform = options.platform ?? process.platform;
  return pathApi(platform).join(userDataDir, NATIVE_HOST_CONFIG_RELATIVE_PATH);
}

/**
 * Resolves the IPC endpoint. Windows uses a named pipe whose name includes a
 * hash of the user data directory, so two OS users never share a pipe.
 * Unix uses a socket under userData unless the path would exceed the macOS
 * Unix domain socket limit, in which case a per-uid tmpdir is used.
 */
export function resolveSocketPath(options: SocketPathOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const userDataDir = options.userDataDir ?? resolveUserDataDir({ ...options, env });

  if (platform === 'win32') {
    // Prefer a real SID when the caller provides one; USERNAME is only a
    // stable-per-user fallback for environments that do not expose it.
    const identity =
      env['PI_USER_SID'] ??
      env['USER_SID'] ??
      env.USERNAME ??
      String(options.uid ?? userInfo().username);
    const hash = createStableHash(`${userDataDir}:${identity}`);
    return `\\\\.\\pipe\\product-intelligence-${hash}`;
  }

  const candidate = pathApi(platform).join(userDataDir, 'native-host', 'native.sock');
  if (Buffer.byteLength(candidate, 'utf8') < MACOS_UNIX_SOCKET_MAX_BYTES) {
    return candidate;
  }

  const uid = options.uid ?? process.getuid?.() ?? userInfo().username;
  const base = options.tmpDir ?? tmpdir();
  return path.join(base, `product-intelligence-${uid}`, 'native.sock');
}

/** Creates a config object with a fresh 32-byte hex token. */
export function createNativeHostConfig(options: NativeHostConfigOptions = {}): NativeHostConfig {
  return {
    socketPath: options.socketPath ?? resolveSocketPath(options),
    token: options.token ?? randomBytes(32).toString('hex'),
    protocolVersion: options.protocolVersion ?? NATIVE_HOST_PROTOCOL_VERSION,
  };
}

function toUserDataDirOptions(options: NativeHostConfigOptions): UserDataDirOptions {
  const result: UserDataDirOptions = {};
  if (options.platform !== undefined) {
    result.platform = options.platform;
  }
  if (options.home !== undefined) {
    result.home = options.home;
  }
  if (options.env !== undefined) {
    result.env = options.env;
  }
  return result;
}

/** Writes the config (0600) and keeps its directories private (0700). */
export async function writeNativeHostConfig(
  config: NativeHostConfig,
  options: NativeHostConfigOptions = {},
): Promise<string> {
  const platform = options.platform ?? process.platform;
  const configPath = options.configPath ?? resolveConfigPath(toUserDataDirOptions(options));

  await ensurePrivateDirectory(path.dirname(configPath));

  const serialized = `${JSON.stringify(config, null, 2)}\n`;
  await writeFile(configPath, serialized, { mode: 0o600 });
  await chmod(configPath, 0o600);

  if (platform !== 'win32' && config.socketPath.startsWith('/')) {
    await ensurePrivateDirectory(path.dirname(config.socketPath));
  }

  return configPath;
}

/** Reads and validates the config written by the desktop installer. */
export async function readNativeHostConfig(
  options: NativeHostConfigOptions = {},
): Promise<{ config: NativeHostConfig; configPath: string }> {
  const configPath = options.configPath ?? resolveConfigPath(toUserDataDirOptions(options));

  let raw: string;
  try {
    raw = await readFile(configPath, 'utf8');
  } catch (error) {
    throw new AppError('INVALID_DATA', `Native host config not found at ${configPath}`, {
      cause: error,
      context: { configPath },
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new AppError('INVALID_DATA', `Native host config at ${configPath} is not JSON`, {
      cause: error,
      context: { configPath },
    });
  }

  const result = NativeHostConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new AppError('INVALID_DATA', `Native host config at ${configPath} is invalid`, {
      cause: result.error,
      context: { configPath },
    });
  }

  return { config: result.data, configPath };
}

/** Creates `directory` if needed and removes group/other access. */
export async function ensurePrivateDirectory(directory: string, mode = 0o700): Promise<void> {
  await mkdir(directory, { recursive: true, mode });
  try {
    await chmod(directory, mode);
  } catch (error) {
    // Windows ACLs do not map onto POSIX modes; failure here is not fatal.
    if (process.platform !== 'win32') {
      throw error;
    }
  }
}

function createStableHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}
