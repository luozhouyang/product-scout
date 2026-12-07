/**
 * Error transport shared by the main process, the sandboxed preload and the
 * renderer.
 *
 * Electron's `ipcMain.handle` serialization preserves only `error.message`, so
 * structured AppError fields are encoded into that message once by the main
 * process. The renderer decodes it exactly once; the preload deliberately does
 * not decode it, because classes do not keep their identity across the context
 * bridge.
 */

export const IPC_ERROR_PREFIX = '__PI_IPC_ERROR__:';

export interface IpcSerializedError {
  code: string;
  message: string;
  retryable: boolean;
  context?: Record<string, unknown>;
}

/** JSON-encodes a structured error into an Error transport message. */
export function serializeIpcError(payload: IpcSerializedError): string {
  return `${IPC_ERROR_PREFIX}${JSON.stringify(payload)}`;
}

function firstJsonObject(value: string): unknown {
  const start = value.indexOf('{');
  if (start < 0) {
    return undefined;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < value.length; index += 1) {
    const character = value[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(value.slice(start, index + 1));
        } catch {
          return undefined;
        }
      }
    }
  }

  return undefined;
}

function asContext(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Extracts the structured payload from an Electron error message. Electron may
 * prefix the message with `Error invoking remote method '…':`, and a broken
 * payload is treated as an opaque error rather than trusted.
 */
export function parseIpcError(error: unknown): IpcSerializedError | undefined {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const marker = message.indexOf(IPC_ERROR_PREFIX);
  if (marker < 0) {
    return undefined;
  }

  const parsed = firstJsonObject(message.slice(marker + IPC_ERROR_PREFIX.length));
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }

  const record = parsed as {
    code?: unknown;
    message?: unknown;
    retryable?: unknown;
    context?: unknown;
  };
  if (typeof record.code !== 'string' || typeof record.message !== 'string') {
    return undefined;
  }

  const context = asContext(record.context);
  return {
    code: record.code,
    message: record.message,
    retryable: record.retryable === true,
    ...(context === undefined ? {} : { context }),
  };
}
