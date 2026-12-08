import { access, chmod, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import type {
  ExtensionStatus,
  InstallNativeHostInput,
  InstallNativeHostResult,
  NativeHostConfig,
  SetExtensionIdInput,
  SetExtensionIdResult,
  UninstallNativeHostInput,
  UninstallNativeHostResult,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import { uninstallNativeHost as uninstallNativeHostManifests } from '../../../../../resources/native-host/src/install.ts';
import { createToken } from './token-store.ts';
import {
  createNativeHostConfig,
  installNativeHost as installNativeHostManifests,
  nativeMessagingRegistryKey,
  resolveConfigPath,
  resolveNativeHostManifestPath,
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
  /** Live socket path; keeps an active bridge on the same endpoint. */
  socketPath?: string;
}

export interface NativeHostInstallation {
  hostPath: string;
  configPath: string;
  config: NativeHostConfig;
  manifests: InstalledNativeHostManifest[];
}

const NATIVE_HOST_BROWSERS: readonly NativeHostBrowser[] = ['chrome', 'chromium', 'edge', 'brave'];

/** The extension id is not part of the checked-in extension build. */
export const EXTENSION_ID_ENV = 'PI_EXTENSION_ID';
export const EXTENSION_IDS_ENV = 'PI_EXTENSION_IDS';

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

export interface ResolveDevelopmentNativeHostPathOptions {
  /** `app.getAppPath()` in development, i.e. `apps/desktop`. */
  appPath: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
}

/**
 * Development builds keep the pkg output in the repo (`resources/native-host/dist`)
 * instead of Electron's `resources` folder, so the packaged-path convention
 * cannot find it. `electron-vite dev` runs with `app.getAppPath() === apps/desktop`.
 */
export function resolveDevelopmentNativeHostPath(
  options: ResolveDevelopmentNativeHostPathOptions,
): string {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const executable = `native-host-${platformTag(platform)}-${arch}${
    platform === 'win32' ? '.exe' : ''
  }`;
  return path.join(options.appPath, '..', '..', 'resources', 'native-host', 'dist', executable);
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
    if (isPermissionError(error)) {
      throw new AppError(
        'INTERNAL_ERROR',
        `Permission denied reading the native host binary at ${hostPath}`,
        { cause: error, context: { hostPath, code: 'EACCES' } },
      );
    }
    throw new AppError('INTERNAL_ERROR', `Native host binary not found at ${hostPath}`, {
      cause: error,
      context: { hostPath },
    });
  }

  const configOptions = {
    ...(options.userDataDir === undefined ? {} : { userDataDir: options.userDataDir }),
    // The native-host config resolver predates the Electron userData override;
    // pass the exact path so the manifest host and desktop read the same file.
    ...(options.userDataDir === undefined
      ? {}
      : { configPath: path.join(options.userDataDir, 'native-host', 'config.json') }),
    ...(options.socketPath === undefined ? {} : { socketPath: options.socketPath }),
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

export interface DetectNativeHostBrowsersOptions {
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export interface NativeHostBrowserStatus {
  browser: NativeHostBrowser;
  /** A real browser profile directory exists for this user. */
  detected: boolean;
  /** The native-messaging manifest for this browser exists on disk. */
  installed: boolean;
  manifestPath: string;
  /** Windows only: the HKCU key that points at the manifest. */
  registryKey?: string;
  profilePath?: string;
}

/**
 * Browser profile directories. macOS/Linux reuse the same roots as the
 * manifest resolver; Windows separates the profile (LOCALAPPDATA) from the
 * manifest (which lives under our own folder and is registered in HKCU).
 */
function resolveBrowserProfilePath(options: {
  browser: NativeHostBrowser;
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
}): string {
  const { browser, platform, home, env } = options;
  if (platform === 'darwin' || platform === 'linux') {
    // <profile>/NativeMessagingHosts/<manifest>.json -> <profile>
    return path.dirname(
      path.dirname(resolveNativeHostManifestPath({ browser, platform, home, env })),
    );
  }

  if (platform === 'win32') {
    const localAppData =
      env.LOCALAPPDATA !== undefined && env.LOCALAPPDATA.trim() !== ''
        ? env.LOCALAPPDATA
        : path.win32.join(home, 'AppData', 'Local');
    const directories: Record<NativeHostBrowser, readonly string[]> = {
      chrome: ['Google', 'Chrome', 'User Data'],
      chromium: ['Chromium', 'User Data'],
      edge: ['Microsoft', 'Edge', 'User Data'],
      brave: ['BraveSoftware', 'Brave-Browser', 'User Data'],
    };
    return path.win32.join(localAppData, ...directories[browser]);
  }

  throw new AppError('INVALID_INPUT', `Unsupported platform for browser detection: ${platform}`);
}

function isMissingPath(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function isPermissionError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'EACCES' || code === 'EPERM';
}

function isPermissionDenied(error: unknown): boolean {
  if (isPermissionError(error)) {
    return true;
  }
  if (error instanceof AppError) {
    return (
      error.context?.['code'] === 'EACCES' ||
      error.context?.['code'] === 'EPERM' ||
      /permission denied/i.test(error.message) ||
      isPermissionDenied(error.cause)
    );
  }
  return false;
}

/** `undefined` means the path does not exist; permission errors never become "not found". */
async function statOrNull(filePath: string): Promise<Awaited<ReturnType<typeof stat>> | undefined> {
  try {
    return await stat(filePath);
  } catch (error) {
    if (isMissingPath(error)) {
      return undefined;
    }
    if (isPermissionError(error)) {
      throw new AppError('INTERNAL_ERROR', `Permission denied while reading ${filePath}`, {
        cause: error,
        context: { path: filePath, code: 'EACCES' },
      });
    }
    throw new AppError('INTERNAL_ERROR', `Unable to read ${filePath}`, {
      cause: error,
      context: { path: filePath },
    });
  }
}

async function isDirectory(directory: string): Promise<boolean> {
  const info = await statOrNull(directory);
  return info?.isDirectory() === true;
}

async function pathExists(filePath: string): Promise<boolean> {
  return (await statOrNull(filePath)) !== undefined;
}

/** Detects installed browsers and whether each already has our manifest. */
export async function detectNativeHostBrowsers(
  options: DetectNativeHostBrowsersOptions = {},
): Promise<NativeHostBrowserStatus[]> {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;

  const result: NativeHostBrowserStatus[] = [];
  for (const browser of NATIVE_HOST_BROWSERS) {
    const manifestPath = resolveNativeHostManifestPath({ browser, platform, home, env });
    const profilePath = resolveBrowserProfilePath({ browser, platform, home, env });
    const installed = await pathExists(manifestPath);
    const detected = await isDirectory(profilePath);

    result.push({
      browser,
      detected,
      installed,
      manifestPath,
      profilePath,
      ...(platform === 'win32' ? { registryKey: nativeMessagingRegistryKey(browser) } : {}),
    });
  }
  return result;
}

export function resolveConfiguredExtensionIds(env: NodeJS.ProcessEnv = process.env): string[] {
  const single = env[EXTENSION_ID_ENV]?.trim();
  if (single !== undefined && single !== '') {
    return [single];
  }
  const multiple = env[EXTENSION_IDS_ENV];
  if (multiple === undefined) {
    return [];
  }
  return multiple
    .split(',')
    .map((extensionId) => extensionId.trim())
    .filter((extensionId) => extensionId !== '');
}

export const EXTENSION_ID_FILE_NAME = 'extension-id.json';

export interface ExtensionIdStoreOptions {
  userDataDir?: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

/** `<userData>/native-host/extension-id.json`; `userData` is an Electron option. */
export function resolveExtensionIdPath(options: ExtensionIdStoreOptions = {}): string {
  if (options.userDataDir !== undefined) {
    return path.join(options.userDataDir, 'native-host', EXTENSION_ID_FILE_NAME);
  }
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;
  return path.join(
    path.dirname(path.dirname(resolveConfigPath({ platform, home, env }))),
    'native-host',
    EXTENSION_ID_FILE_NAME,
  );
}

/**
 * Reads the persisted extension id. This is the packaged-app mechanism: the
 * settings UI writes the id the browser reports for the loaded extension, and
 * every install afterwards uses it without requiring an environment variable.
 */
export async function readPersistedExtensionId(
  options: ExtensionIdStoreOptions = {},
): Promise<string | undefined> {
  const filePath = resolveExtensionIdPath(options);
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if (isMissingPath(error)) {
      return undefined;
    }
    if (isPermissionError(error)) {
      throw new AppError('INTERNAL_ERROR', `Permission denied reading ${filePath}`, {
        cause: error,
        context: { path: filePath, code: 'EACCES' },
      });
    }
    throw new AppError('INTERNAL_ERROR', `Unable to read ${filePath}`, {
      cause: error,
      context: { path: filePath },
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new AppError('INVALID_DATA', `Extension id file at ${filePath} is not JSON`, {
      cause: error,
      context: { path: filePath },
    });
  }

  const extensionId =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as { extensionId?: unknown }).extensionId
      : undefined;
  if (typeof extensionId !== 'string' || !/^[a-p]{32}$/u.test(extensionId)) {
    throw new AppError('INVALID_DATA', `Extension id file at ${filePath} is invalid`, {
      context: { path: filePath },
    });
  }
  return extensionId;
}

export async function writePersistedExtensionId(
  extensionId: string,
  options: ExtensionIdStoreOptions = {},
): Promise<string> {
  assertExtensionIds([extensionId]);
  const filePath = resolveExtensionIdPath(options);
  const directory = path.dirname(filePath);
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700).catch(() => undefined);
    await writeFile(filePath, `${JSON.stringify({ extensionId }, null, 2)}\n`, { mode: 0o600 });
    await chmod(filePath, 0o600).catch(() => undefined);
  } catch (error) {
    if (isPermissionError(error)) {
      throw new AppError('INTERNAL_ERROR', `Permission denied writing ${filePath}`, {
        cause: error,
        context: { path: filePath, code: 'EACCES' },
      });
    }
    throw new AppError('INTERNAL_ERROR', `Unable to write ${filePath}`, {
      cause: error,
      context: { path: filePath },
    });
  }
  return filePath;
}

function assertExtensionIds(extensionIds: readonly string[]): void {
  if (extensionIds.length === 0) {
    throw new AppError(
      'INVALID_INPUT',
      `Extension ID is not configured. Set ${EXTENSION_ID_ENV} (or ${EXTENSION_IDS_ENV}) to the 32-character extension id before installing the native host.`,
    );
  }

  const invalid = extensionIds.find((extensionId) => !/^[a-p]{32}$/u.test(extensionId));
  if (invalid !== undefined) {
    throw new AppError(
      'INVALID_INPUT',
      `Extension ID mismatch: "${invalid}" must be 32 characters in the a-p range`,
      { context: { extensionId: invalid } },
    );
  }
}

export interface InstallNativeHostForBrowserOptions extends Omit<
  InstallNativeHostFromResourcesOptions,
  'extensionIds' | 'browsers'
> {
  browser: NativeHostBrowser;
  extensionIds?: readonly string[];
  /** Write the manifest even when the browser profile is absent (repair/tests). */
  force?: boolean;
}

export interface BrowserNativeHostInstallation {
  browser: NativeHostBrowser;
  hostPath: string;
  configPath: string;
  config: NativeHostConfig;
  manifestPath: string;
}

/**
 * Installs for exactly one detected browser. Detection failure is reported
 * instead of silently writing into a profile that does not exist.
 */
export async function installNativeHostForBrowser(
  options: InstallNativeHostForBrowserOptions,
): Promise<BrowserNativeHostInstallation> {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;
  const extensionIds = options.extensionIds ?? resolveConfiguredExtensionIds(env);
  assertExtensionIds(extensionIds);

  const browsers = await detectNativeHostBrowsers({ platform, home, env });
  const target = browsers.find((browser) => browser.browser === options.browser);
  if (target === undefined) {
    throw new AppError('INVALID_INPUT', `Unknown browser: ${options.browser}`);
  }
  if (!target.detected && options.force !== true) {
    const detected = browsers
      .filter((browser) => browser.detected)
      .map((browser) => browser.browser);
    throw new AppError(
      'INVALID_INPUT',
      `No ${options.browser} browser profile was found for this user${
        detected.length === 0 ? '' : ` (detected: ${detected.join(', ')})`
      }`,
      { context: { browser: options.browser, detected } },
    );
  }

  let installation: NativeHostInstallation;
  try {
    installation = await installNativeHostFromResources({
      ...options,
      extensionIds,
      browsers: [options.browser],
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isPermissionDenied(error)) {
      throw new AppError(
        'INTERNAL_ERROR',
        `Permission denied writing the native host manifest or config for ${options.browser}`,
        { cause: error, context: { browser: options.browser, code: 'EACCES' } },
      );
    }
    throw new AppError('INTERNAL_ERROR', `Native host installation failed for ${options.browser}`, {
      cause: error,
      context: { browser: options.browser },
    });
  }
  const manifest = installation.manifests[0];
  if (manifest === undefined) {
    throw new AppError('INTERNAL_ERROR', 'Native host manifest was not written', {
      context: { browser: options.browser },
    });
  }

  return {
    browser: options.browser,
    hostPath: installation.hostPath,
    configPath: installation.configPath,
    config: installation.config,
    manifestPath: manifest.manifestPath,
  };
}

export interface UninstallNativeHostForBrowserOptions {
  browser: NativeHostBrowser;
  userDataDir?: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
  exec?: ExecFn;
}

export interface NativeHostUninstallResult {
  /** Manifest paths that existed before uninstall and were removed. */
  removedManifests: string[];
  manifestPath: string;
  removed: boolean;
  configRemoved: boolean;
}

/**
 * Removes one browser's manifest/registry entry. The shared config is removed
 * only when no other browser still references the host; otherwise the live
 * installation for the remaining browsers would lose its token/socket path.
 */
export async function uninstallNativeHostForBrowser(
  options: UninstallNativeHostForBrowserOptions,
): Promise<NativeHostUninstallResult> {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const env = options.env ?? process.env;

  const before = await detectNativeHostBrowsers({ platform, home, env });
  const target = before.find((browser) => browser.browser === options.browser);
  const manifestPath =
    target?.manifestPath ??
    resolveNativeHostManifestPath({ browser: options.browser, platform, home, env });
  const existed = target?.installed === true;

  let removedPaths: string[] = [];
  try {
    const result = await uninstallNativeHostManifests({
      browsers: [options.browser],
      platform,
      home,
      env,
      ...(options.exec === undefined ? {} : { exec: options.exec }),
    });
    removedPaths = result.removed;
  } catch (error) {
    if (isPermissionDenied(error)) {
      throw new AppError(
        'INTERNAL_ERROR',
        `Permission denied removing the native host manifest for ${options.browser}`,
        { cause: error, context: { browser: options.browser, code: 'EACCES' } },
      );
    }
    throw new AppError(
      'INTERNAL_ERROR',
      `Failed to remove the native host manifest for ${options.browser}`,
      { cause: error, context: { browser: options.browser } },
    );
  }

  const after = await detectNativeHostBrowsers({ platform, home, env });
  const remaining = after.filter((browser) => browser.installed);
  let configRemoved = false;
  if (remaining.length === 0) {
    const configPath =
      options.userDataDir === undefined
        ? resolveConfigPath({ platform, home, env })
        : path.join(options.userDataDir, 'native-host', 'config.json');
    if (await pathExists(configPath)) {
      try {
        await rm(configPath, { force: true });
        configRemoved = true;
      } catch {
        configRemoved = false;
      }
    }
  }

  const actuallyRemoved = existed && removedPaths.includes(manifestPath);
  return {
    removedManifests: actuallyRemoved ? [manifestPath] : [],
    manifestPath,
    removed: actuallyRemoved,
    configRemoved,
  };
}

export interface ExtensionConnectionStatus {
  connected: boolean;
  connectionCount: number;
  socketPath?: string;
}

export interface DesktopExtensionServiceOptions {
  userDataDir: string;
  resourcesPath?: string;
  hostPath?: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  home?: string;
  env?: NodeJS.ProcessEnv;
  exec?: ExecFn;
  extensionIds?: readonly string[];
  /**
   * Live native-host config. Supplying this reuses the running server's token
   * so installing a manifest never invalidates the current bridge.
   */
  nativeHostConfig?: () => NativeHostConfig | Promise<NativeHostConfig>;
  /** Live process state, supplied by `DesktopContainer.extensionStatus`. */
  connectionStatus: () => ExtensionConnectionStatus;
}

/**
 * Implements the `ExtensionService` contract on top of the native-host
 * installer. No browser connection is invented: `connected` comes from the
 * socket server and `installed` from the manifest files on disk.
 */
export class DesktopExtensionService {
  private readonly options: DesktopExtensionServiceOptions;

  constructor(options: DesktopExtensionServiceOptions) {
    this.options = options;
  }

  async getStatus(): Promise<ExtensionStatus> {
    const browsers = await this.detectBrowsers();
    const installed = browsers.filter((browser) => browser.installed);
    const first = installed[0] ?? browsers.find((browser) => browser.detected);
    const connection = this.options.connectionStatus();
    const extensionId = await this.resolveExtensionId();

    return {
      installed: installed.length > 0,
      connected: connection.connected,
      browsers: browsers.map((browser) => ({
        browser: browser.browser,
        detected: browser.detected,
        installed: browser.installed,
      })),
      ...(first === undefined ? {} : { browser: first.browser }),
      ...(extensionId === undefined ? {} : { extensionId }),
    };
  }

  async installNativeHost(input: InstallNativeHostInput): Promise<InstallNativeHostResult> {
    const installation = await this.installForBrowser(input.browser, input.force === true);
    return {
      installed: true,
      manifestPath: installation.manifestPath,
      socketPath: installation.config.socketPath,
    };
  }

  async uninstallNativeHost(input: UninstallNativeHostInput): Promise<UninstallNativeHostResult> {
    const result = await uninstallNativeHostForBrowser({
      browser: input.browser,
      userDataDir: this.options.userDataDir,
      ...(this.options.platform === undefined ? {} : { platform: this.options.platform }),
      ...(this.options.home === undefined ? {} : { home: this.options.home }),
      ...(this.options.env === undefined ? {} : { env: this.options.env }),
      ...(this.options.exec === undefined ? {} : { exec: this.options.exec }),
    });
    return {
      removed: result.removed,
      manifestPath: result.manifestPath,
      configRemoved: result.configRemoved,
    };
  }

  async setExtensionId(input: SetExtensionIdInput): Promise<SetExtensionIdResult> {
    await writePersistedExtensionId(input.extensionId, this.extensionIdOptions());
    return { extensionId: input.extensionId };
  }

  async detectBrowsers(): Promise<NativeHostBrowserStatus[]> {
    return detectNativeHostBrowsers({
      ...(this.options.platform === undefined ? {} : { platform: this.options.platform }),
      ...(this.options.home === undefined ? {} : { home: this.options.home }),
      ...(this.options.env === undefined ? {} : { env: this.options.env }),
    });
  }

  private extensionIdOptions(): ExtensionIdStoreOptions {
    return {
      userDataDir: this.options.userDataDir,
      ...(this.options.platform === undefined ? {} : { platform: this.options.platform }),
      ...(this.options.home === undefined ? {} : { home: this.options.home }),
      ...(this.options.env === undefined ? {} : { env: this.options.env }),
    };
  }

  /** Explicit option > persisted userData value > environment override. */
  private async resolveExtensionId(): Promise<string | undefined> {
    if (this.options.extensionIds !== undefined && this.options.extensionIds.length > 0) {
      return this.options.extensionIds[0];
    }
    const persisted = await readPersistedExtensionId(this.extensionIdOptions());
    if (persisted !== undefined) {
      return persisted;
    }
    const env = this.options.env ?? process.env;
    return resolveConfiguredExtensionIds(env)[0];
  }

  private async installForBrowser(
    browser: NativeHostBrowser,
    force: boolean,
  ): Promise<BrowserNativeHostInstallation> {
    const extensionId = await this.resolveExtensionId();
    const liveConfig = await this.options.nativeHostConfig?.();
    return installNativeHostForBrowser({
      browser,
      userDataDir: this.options.userDataDir,
      ...(this.options.resourcesPath === undefined
        ? {}
        : { resourcesPath: this.options.resourcesPath }),
      ...(this.options.hostPath === undefined ? {} : { hostPath: this.options.hostPath }),
      ...(extensionId === undefined ? {} : { extensionIds: [extensionId] }),
      ...(this.options.platform === undefined ? {} : { platform: this.options.platform }),
      ...(this.options.arch === undefined ? {} : { arch: this.options.arch }),
      ...(this.options.home === undefined ? {} : { home: this.options.home }),
      ...(this.options.env === undefined ? {} : { env: this.options.env }),
      ...(this.options.exec === undefined ? {} : { exec: this.options.exec }),
      ...(liveConfig === undefined
        ? {}
        : { token: liveConfig.token, socketPath: liveConfig.socketPath }),
      force,
    });
  }
}

export function createDesktopExtensionService(
  options: DesktopExtensionServiceOptions,
): DesktopExtensionService {
  return new DesktopExtensionService(options);
}
