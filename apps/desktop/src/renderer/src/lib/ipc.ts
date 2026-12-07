import type {
  IpcChannel,
  IpcEventChannel,
  IpcEventPayload,
  IpcInput,
  IpcOutput,
} from '@product-intelligence/contracts';

import type { ProductIntelligenceApi } from '../../../preload/api';

declare global {
  interface Window {
    productIntelligence: ProductIntelligenceApi;
  }
}

export const IPC_ERROR_PREFIX = '__PI_IPC_ERROR__:';

export interface IpcClientErrorOptions {
  code: string;
  message: string;
  retryable?: boolean;
  context?: Record<string, unknown>;
}

/**
 * Renderer-side structured IPC error. The preload normally decodes it already;
 * this decoder also handles errors that were thrown before reaching preload
 * (for example a missing preload bridge in a browser test).
 */
export class IpcClientError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly context: Record<string, unknown> | undefined;

  constructor(options: IpcClientErrorOptions) {
    super(options.message);
    this.name = 'IpcClientError';
    this.code = options.code;
    this.retryable = options.retryable ?? false;
    this.context = options.context;
  }
}

export function isIpcClientError(value: unknown): value is IpcClientError {
  return value instanceof IpcClientError;
}

function normalizeIpcError(error: unknown): IpcClientError {
  if (error instanceof IpcClientError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  const marker = message.indexOf(IPC_ERROR_PREFIX);
  if (marker >= 0) {
    try {
      const payload = JSON.parse(message.slice(marker + IPC_ERROR_PREFIX.length)) as {
        code?: unknown;
        message?: unknown;
        retryable?: unknown;
        context?: unknown;
      };
      if (typeof payload.code === 'string' && typeof payload.message === 'string') {
        const context =
          typeof payload.context === 'object' &&
          payload.context !== null &&
          !Array.isArray(payload.context)
            ? (payload.context as Record<string, unknown>)
            : undefined;
        return new IpcClientError({
          code: payload.code,
          message: payload.message,
          retryable: payload.retryable === true,
          ...(context === undefined ? {} : { context }),
        });
      }
    } catch {
      // Use the opaque error below.
    }
  }

  return new IpcClientError({
    code: 'INTERNAL_ERROR',
    message: message === '' ? 'IPC request failed' : message,
    retryable: false,
  });
}

function requireApi(): ProductIntelligenceApi {
  if (typeof window === 'undefined' || window.productIntelligence === undefined) {
    throw new IpcClientError({
      code: 'INTERNAL_ERROR',
      message: 'The desktop preload API is not available',
      retryable: false,
    });
  }
  return window.productIntelligence;
}

export async function invokeIpc<K extends IpcChannel>(
  channel: K,
  input: IpcInput<K>,
): Promise<IpcOutput<K>> {
  try {
    return await requireApi().invoke(channel, input);
  } catch (error) {
    throw normalizeIpcError(error);
  }
}

export function subscribeIpcEvent<K extends IpcEventChannel>(
  event: K,
  listener: (payload: IpcEventPayload<K>) => void,
): () => void {
  return requireApi().on(event, listener);
}

export const ipc = {
  invoke: invokeIpc,
  on: subscribeIpcEvent,
};
