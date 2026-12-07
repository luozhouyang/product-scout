import { REDACTED } from '@product-intelligence/shared';
import { join } from 'node:path';
import pino, { type DestinationStream, type LogFn, type Logger, type LoggerOptions } from 'pino';

/**
 * Keys whose values must never reach a log file: credentials (`apiKey`,
 * `authorization`, tokens, cookies, passwords) and complete page payloads
 * (`html`, `pageContent`, response bodies). Matching is case-insensitive and
 * applies at every depth.
 */
const SENSITIVE_KEY_PATTERN =
  /(api[-_]?key|access[-_]?key|private[-_]?key|token|authorization|cookie|password|passwd|secret|credential|session|html|page[-_]?content|raw[-_]?content|text[-_]?content|body|content)/i;

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const API_KEY_PATTERN = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/gi;

const CIRCULAR = '[Circular]';

export interface CreateLoggerOptions {
  /** Directory that receives daily rotating `app.*.log` files. */
  logsDir: string;
  /** Defaults to `LOG_LEVEL`, then `PI_LOG_LEVEL`, then `info`. */
  level?: string;
  /** Bound to every record from the returned logger as a child logger. */
  module?: string;
  /**
   * Test/advanced injection point. When provided the pino-roll transport is
   * skipped so callers can capture records synchronously.
   */
  destination?: DestinationStream;
}

export interface LogContext {
  module?: string;
  taskId?: string;
  connectorId?: string;
  correlationId?: string;
  errorCode?: string;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function redactString(value: string): string {
  return value.replace(BEARER_PATTERN, `Bearer ${REDACTED}`).replace(API_KEY_PATTERN, REDACTED);
}

function sanitizeError(error: Error): Record<string, unknown> {
  const candidate = error as Error & {
    code?: unknown;
    retryable?: unknown;
  };
  return {
    name: error.name,
    ...(typeof candidate.code === 'string' ? { code: candidate.code } : {}),
    message: redactString(error.message),
    ...(typeof candidate.retryable === 'boolean' ? { retryable: candidate.retryable } : {}),
  };
}

function redact(value: unknown, ancestors: readonly object[]): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return redactString(value);
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (value instanceof Error) {
    return sanitizeError(value);
  }

  if (value instanceof Date) {
    return value;
  }

  if (!Array.isArray(value) && !isPlainObject(value)) {
    return value;
  }

  if (ancestors.includes(value)) {
    return CIRCULAR;
  }

  const nextAncestors = [...ancestors, value];

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, nextAncestors));
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redact(entry, nextAncestors);
  }
  return result;
}

/**
 * Returns a deep, log-safe copy of `value`.
 *
 * Credential-shaped keys and full page bodies become `[REDACTED]`; Error
 * instances are reduced to `name`, `code`, `message` and `retryable` (no
 * stack); bearer tokens and API-key-shaped strings in messages are censored.
 * The input is never mutated.
 */
export function redactForLog(value: unknown): unknown {
  return redact(value, []);
}

function defaultLevel(): string {
  return process.env['LOG_LEVEL'] ?? process.env['PI_LOG_LEVEL'] ?? 'info';
}

/** ISO-8601 timestamp under the `timestamp` key required by §18.2. */
function isoTimestamp(): string {
  return `,"timestamp":"${new Date().toISOString()}"`;
}

function buildOptions(options: CreateLoggerOptions): LoggerOptions {
  return {
    level: options.level ?? defaultLevel(),
    // `null` disables pino's default `pid`/`hostname` base fields; with
    // `exactOptionalPropertyTypes` an explicit `undefined` is not assignable.
    base: null,
    timestamp: isoTimestamp,
    // Defence in depth: the hook below redacts arbitrary nested objects, while
    // these paths cover pino's own bindings/serializers.
    redact: {
      paths: [
        '*.apiKey',
        '*.api_key',
        '*.authorization',
        '*.token',
        '*.cookie',
        '*.password',
        '*.secret',
        'headers.authorization',
        'headers.cookie',
      ],
      censor: REDACTED,
    },
    hooks: {
      logMethod(this: Logger, args: Parameters<LogFn>, method: LogFn): void {
        if (args.length > 0 && typeof args[0] === 'object' && args[0] !== null) {
          args[0] = redactForLog(args[0]) as never;
        }
        method.apply(this, args);
      },
    },
    ...(options.destination === undefined
      ? {
          transport: {
            target: 'pino-roll',
            options: {
              file: join(options.logsDir, 'app'),
              frequency: 'daily',
              mkdir: true,
            },
          },
        }
      : {}),
  };
}

/**
 * Creates the application logger once per process.
 *
 * Records are JSON with an ISO `timestamp`, no `pid`/`hostname` base fields,
 * and deep redaction of credentials and page bodies. File output rotates daily
 * into `logsDir` via `pino-roll`. Use `logger.child({ module, taskId,
 * connectorId, correlationId, errorCode })` for module/task context.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const logger = pino(buildOptions(options), options.destination);
  return options.module === undefined ? logger : logger.child({ module: options.module });
}
