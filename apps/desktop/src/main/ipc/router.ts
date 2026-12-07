import {
  IpcMap,
  type IpcChannel,
  type IpcInput,
  type IpcOutput,
} from '@product-intelligence/contracts';
import { AppError, isAppError, type AppErrorCode } from '@product-intelligence/shared';

import { getAppInfo, type AppService } from './handlers/app';
import type { ResearchIpcHandlers } from './handlers/research';
import { getDashboardSummary, type DashboardService } from './handlers/dashboard';
import { backupDatabase, getDatabaseInfo, type DatabaseService } from './handlers/database';
import { getExtensionStatus, installNativeHost, type ExtensionService } from './handlers/extension';
import { listPlatforms, setPlatformEnabled, type PlatformsService } from './handlers/platforms';
import { getSettings, updateSettings, type SettingsService } from './handlers/settings';

/**
 * The renderer-facing IPC contract is the `IpcMap` in
 * `@product-intelligence/contracts`. Every handler validates both its input and
 * its output with the contract's Zod schemas, so a buggy service cannot send a
 * shape the renderer never agreed to.
 */
export const IPC_ERROR_PREFIX = '__PI_IPC_ERROR__:';

export interface IpcErrorPayload {
  code: AppErrorCode;
  message: string;
  retryable: boolean;
  context?: Record<string, unknown>;
}

export class IpcError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  readonly context: Record<string, unknown> | undefined;

  constructor(payload: IpcErrorPayload) {
    const context = sanitizeContext(payload.context);
    const serialized: IpcErrorPayload =
      context === undefined
        ? { code: payload.code, message: payload.message, retryable: payload.retryable }
        : {
            code: payload.code,
            message: payload.message,
            retryable: payload.retryable,
            context,
          };
    super(`${IPC_ERROR_PREFIX}${JSON.stringify(serialized)}`);
    this.name = 'IpcError';
    this.code = payload.code;
    this.retryable = payload.retryable;
    this.context = context;
  }

  get payload(): IpcErrorPayload {
    return this.context === undefined
      ? { code: this.code, message: this.transportMessage, retryable: this.retryable }
      : {
          code: this.code,
          message: this.transportMessage,
          retryable: this.retryable,
          context: this.context,
        };
  }

  private get transportMessage(): string {
    const raw = this.message.slice(IPC_ERROR_PREFIX.length);
    const parsed = JSON.parse(raw) as { message?: unknown };
    return typeof parsed.message === 'string' ? parsed.message : 'IPC request failed';
  }
}

interface ParseSuccess<T> {
  success: true;
  data: T;
}

interface ParseFailure {
  success: false;
  error: unknown;
}

type ParseResult<T> = ParseSuccess<T> | ParseFailure;

export interface IpcSchema<T> {
  parse(value: unknown): T;
  safeParse?(value: unknown): ParseResult<T>;
}

export interface IpcHandlerDefinition<TInput, TOutput> {
  channel?: string;
  input: IpcSchema<TInput>;
  output?: IpcSchema<TOutput>;
  handler: (input: TInput, event: IpcInvokeEvent) => TOutput | Promise<TOutput>;
}

export interface IpcInvokeEvent {
  senderFrame?: { url: string } | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcInvokeEvent, input: unknown) => unknown): void;
  removeHandler?(channel: string): void;
}

export type IpcHandler = (event: IpcInvokeEvent, input: unknown) => Promise<unknown>;

/**
 * Injected read-only services. Every service is optional: a missing service is
 * reported as `NOT_IMPLEMENTED` rather than replaced with mock data.
 */
export interface IpcServices {
  app?: AppService;
  settings?: SettingsService;
  extension?: ExtensionService;
  database?: DatabaseService;
  platforms?: PlatformsService;
  dashboard?: DashboardService;
  research?: ResearchIpcHandlers;
}

export interface IpcRouterOptions {
  /** Extra trusted renderer origins (usually the Vite dev server URL). */
  allowedOrigins?: readonly string[];
  /** Full override used by tests or non-standard shells. */
  isTrustedSender?: (event: IpcInvokeEvent) => boolean;
}

export interface IpcRouter {
  readonly channels: readonly IpcChannel[];
  invoke(channel: string, event: IpcInvokeEvent, input: unknown): Promise<unknown>;
}

function sanitizeContext(
  context: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (context === undefined) {
    return undefined;
  }
  try {
    const serialized = JSON.stringify(context);
    if (serialized === undefined) {
      return undefined;
    }
    const parsed = JSON.parse(serialized) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    // Non-serializable diagnostics must never break the IPC response.
    return undefined;
  }
}

function safeParse<T>(schema: IpcSchema<T>, value: unknown): ParseResult<T> {
  try {
    if (typeof schema.safeParse === 'function') {
      return schema.safeParse(value);
    }
    return { success: true, data: schema.parse(value) };
  } catch (error) {
    return { success: false, error };
  }
}

function validationContext(error: unknown): Record<string, unknown> | undefined {
  const issues = (error as { issues?: unknown } | null | undefined)?.issues;
  if (!Array.isArray(issues)) {
    return undefined;
  }
  return {
    issues: issues.slice(0, 4).map((issue) => {
      const record = issue as { path?: unknown; message?: unknown };
      return {
        path: Array.isArray(record.path) ? record.path.map(String).join('.') : '',
        message: typeof record.message === 'string' ? record.message : 'Invalid value',
      };
    }),
  };
}

function toIpcError(error: unknown): IpcError {
  if (error instanceof IpcError) {
    return error;
  }

  if (isAppError(error)) {
    return new IpcError({
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.context === undefined ? {} : { context: error.context }),
    });
  }

  // Unexpected errors are deliberately opaque: their message, stack and any
  // attached data could contain database paths, tokens or model prompts.
  return new IpcError({
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred',
    retryable: false,
  });
}

/**
 * Wraps a channel implementation with sender-independent validation and error
 * serialization. Sender validation happens in the router because it needs the
 * IPC event.
 */
export function createIpcHandler<TInput = unknown, TOutput = unknown>(
  definition: IpcHandlerDefinition<TInput, TOutput>,
): (event: IpcInvokeEvent, input?: unknown) => Promise<TOutput> {
  const channel = definition.channel ?? 'unknown';

  return async (event, rawInput) => {
    try {
      const parsedInput = safeParse(definition.input, rawInput);
      if (!parsedInput.success) {
        const context = validationContext(parsedInput.error);
        throw new IpcError({
          code: 'INVALID_INPUT',
          message: `Invalid input for IPC channel "${channel}"`,
          retryable: false,
          ...(context === undefined ? {} : { context }),
        });
      }

      const output = await definition.handler(parsedInput.data, event);

      if (definition.output === undefined) {
        return output;
      }

      const parsedOutput = safeParse(definition.output, output);
      if (!parsedOutput.success) {
        const context = validationContext(parsedOutput.error);
        throw new IpcError({
          code: 'INTERNAL_ERROR',
          message: `IPC channel "${channel}" returned an invalid response`,
          retryable: false,
          ...(context === undefined ? {} : { context }),
        });
      }
      return parsedOutput.data;
    } catch (error) {
      throw toIpcError(error);
    }
  };
}

function fromMap<K extends IpcChannel>(
  channel: K,
  handler: (input: IpcInput<K>, event: IpcInvokeEvent) => IpcOutput<K> | Promise<IpcOutput<K>>,
): IpcHandler {
  return createIpcHandler({
    channel,
    input: IpcMap[channel].input as unknown as IpcSchema<IpcInput<K>>,
    output: IpcMap[channel].output as unknown as IpcSchema<IpcOutput<K>>,
    handler,
  });
}

function notImplemented(channel: IpcChannel): IpcHandler {
  return fromMap(channel, () => {
    throw new AppError('NOT_IMPLEMENTED', `${channel} is not implemented yet`);
  });
}

function buildHandlers(services: IpcServices): Record<IpcChannel, IpcHandler> {
  const handlers = {} as Record<IpcChannel, IpcHandler>;
  for (const channel of Object.keys(IpcMap) as IpcChannel[]) {
    handlers[channel] = notImplemented(channel);
  }

  handlers['app.getInfo'] = fromMap('app.getInfo', () => getAppInfo(services.app));

  handlers['settings.get'] = fromMap('settings.get', () => getSettings(services.settings));
  handlers['settings.update'] = fromMap('settings.update', (input) =>
    updateSettings(services.settings, input),
  );

  handlers['extension.getStatus'] = fromMap('extension.getStatus', () =>
    getExtensionStatus(services.extension),
  );
  handlers['extension.installNativeHost'] = fromMap('extension.installNativeHost', (input) =>
    installNativeHost(services.extension, input),
  );

  handlers['database.getInfo'] = fromMap('database.getInfo', () =>
    getDatabaseInfo(services.database),
  );
  handlers['database.backup'] = fromMap('database.backup', (input) =>
    backupDatabase(services.database, input),
  );

  handlers['platforms.list'] = fromMap('platforms.list', () => listPlatforms(services.platforms));
  handlers['platforms.setEnabled'] = fromMap('platforms.setEnabled', (input) =>
    setPlatformEnabled(services.platforms, input),
  );

  handlers['dashboard.getSummary'] = fromMap('dashboard.getSummary', () =>
    getDashboardSummary(services.dashboard),
  );

  // Research handlers validate their own inputs and return contract-typed
  // values, so they are attached directly rather than re-wrapped.
  if (services.research !== undefined) {
    const research = services.research;
    for (const [channel, handler] of Object.entries(research)) {
      if (channel in handlers) {
        handlers[channel as IpcChannel] = async (_event, input) => handler(input);
      }
    }
  }

  return handlers;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** True when the frame URL belongs to the main renderer or a local dev server. */
export function isTrustedIpcSender(
  event: IpcInvokeEvent,
  allowedOrigins: readonly string[] = [],
): boolean {
  const frameUrl = event.senderFrame?.url;
  if (frameUrl === undefined || frameUrl === '') {
    return false;
  }

  let url: URL;
  try {
    url = new URL(frameUrl);
  } catch {
    return false;
  }

  if (url.protocol === 'file:') {
    return true;
  }

  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return LOOPBACK_HOSTS.has(url.hostname) || allowedOrigins.includes(url.origin);
  }

  return false;
}

export function createIpcRouter(services: IpcServices, options: IpcRouterOptions = {}): IpcRouter {
  const handlers = buildHandlers(services);
  const channels = Object.keys(IpcMap) as IpcChannel[];
  const trusted =
    options.isTrustedSender ??
    ((event: IpcInvokeEvent) => isTrustedIpcSender(event, options.allowedOrigins));

  return {
    channels,
    async invoke(channel, event, input) {
      if (!(channel in handlers)) {
        throw new IpcError({
          code: 'INVALID_INPUT',
          message: `Unknown IPC channel "${channel}"`,
          retryable: false,
        });
      }

      if (!trusted(event)) {
        throw new IpcError({
          code: 'INVALID_INPUT',
          message: 'Untrusted IPC sender',
          retryable: false,
        });
      }

      return handlers[channel as IpcChannel](event, input);
    },
  };
}

/**
 * Registers one `ipcMain.handle` per contract channel. Channels without a
 * wired service still resolve to a structured `NOT_IMPLEMENTED` error, so the
 * renderer never hits Electron's opaque "no handler registered" failure.
 */
export function registerIpcHandlers(
  ipcMain: IpcMainLike,
  services: IpcServices,
  options: IpcRouterOptions = {},
): void {
  const router = createIpcRouter(services, options);
  for (const channel of router.channels) {
    ipcMain.handle(channel, (event, input) => router.invoke(channel, event, input));
  }
}
