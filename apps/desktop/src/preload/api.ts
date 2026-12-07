import type {
  IpcChannel,
  IpcEventChannel,
  IpcEventPayload,
  IpcInput,
  IpcOutput,
} from '@product-intelligence/contracts';

/** Browser-side shape of Electron's `ipcRenderer`; injected for testability. */
export interface IpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
}

export const IPC_ERROR_PREFIX = '__PI_IPC_ERROR__:';

export interface IpcClientErrorOptions {
  code: string;
  message: string;
  retryable?: boolean;
  context?: Record<string, unknown>;
}

/**
 * The renderer never sees Electron's serialized Error (which only preserves
 * `message`). The router encodes the structured payload into the message; this
 * class turns it back into a normal error with a stable `code`.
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

function decodeIpcError(error: unknown): IpcClientError {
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
      // Fall through to the opaque error below.
    }
  }

  return new IpcClientError({
    code: 'INTERNAL_ERROR',
    message: message === '' ? 'IPC request failed' : message,
    retryable: false,
  });
}

export interface ProductIntelligenceApi {
  invoke<K extends IpcChannel>(channel: K, input: IpcInput<K>): Promise<IpcOutput<K>>;
  on<K extends IpcEventChannel>(
    event: K,
    listener: (payload: IpcEventPayload<K>) => void,
  ): () => void;
  /** Backwards-compatible convenience wrapper over `invoke('app.getInfo')`. */
  app: {
    getInfo: () => Promise<IpcOutput<'app.getInfo'>>;
  };
}

/**
 * The only surface exposed to the renderer. No `ipcRenderer`, `require` or
 * `process` object escapes this closure.
 */
export function createApi(ipcRenderer: IpcRendererLike): ProductIntelligenceApi {
  const invoke = <K extends IpcChannel>(channel: K, input: IpcInput<K>): Promise<IpcOutput<K>> =>
    ipcRenderer
      .invoke(channel, input)
      .then((result) => result as IpcOutput<K>)
      .catch((error: unknown) => {
        throw decodeIpcError(error);
      });

  return {
    invoke,
    on(event, listener) {
      const wrapped = (_event: unknown, payload: unknown): void => {
        listener(payload as IpcEventPayload<typeof event>);
      };
      ipcRenderer.on(event, wrapped);
      return () => {
        ipcRenderer.removeListener(event, wrapped);
      };
    },
    app: {
      getInfo: () => invoke('app.getInfo', undefined),
    },
  };
}
