import {
  failed,
  rateLimited,
  unavailable,
  type ConnectorResult,
} from '@product-intelligence/connector-sdk';
import type {
  CollectAction,
  CollectPlatform,
  CollectResultPayload,
} from '@product-intelligence/contracts';

/**
 * Injectable port between the desktop connectors and the browser extension.
 *
 * The production implementation (`createExtensionCollectionGateway`) sends one
 * `collect.task` through the native-messaging `ExtensionGateway.sendTask` and
 * resolves with the aggregated result chunks. Tests supply a deterministic
 * fake; connectors never synthesise marketplace records themselves.
 */
export interface CollectionGatewayRequest {
  platform: CollectPlatform;
  action: CollectAction;
  url: string;
  query?: string;
  maxItems?: number;
  checkpoint?: string;
}

export interface CollectionGateway {
  collect(input: CollectionGatewayRequest): Promise<CollectResultPayload>;
}

export type CollectionGatewayFailureStatus = 'failed' | 'rate_limited' | 'unavailable';

export interface CollectionGatewayFailureOptions {
  retryable?: boolean;
  status?: CollectionGatewayFailureStatus;
}

function statusForCode(code: string): CollectionGatewayFailureStatus {
  switch (code) {
    case 'RATE_LIMITED':
      return 'rate_limited';
    case 'CONNECTOR_UNAVAILABLE':
    case 'BROWSER_DISCONNECTED':
      return 'unavailable';
    // Anti-bot signals are terminal for the requested page; the connector
    // reports them as a failure with the original code preserved.
    case 'FORBIDDEN':
    case 'CAPTCHA':
    case 'BLOCKED':
      return 'failed';
    default:
      return 'failed';
  }
}

/**
 * Error raised by a collection gateway implementation. The desktop
 * `ExtensionGateway` raises `AppError` with the same structural fields, so the
 * mapper below accepts both shapes without importing app-layer code.
 */
export class CollectionGatewayError extends Error {
  readonly code: string;

  readonly retryable: boolean;

  readonly status: CollectionGatewayFailureStatus;

  constructor(code: string, message: string, options: CollectionGatewayFailureOptions = {}) {
    super(message);
    this.name = 'CollectionGatewayError';
    this.code = code;
    this.status = options.status ?? statusForCode(code);
    this.retryable =
      options.retryable ?? (this.status === 'rate_limited' || this.status === 'unavailable');
  }
}

interface GatewayErrorShape {
  code?: unknown;
  errorCode?: unknown;
  context?: unknown;
  message?: unknown;
  retryable?: unknown;
  status?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFailureStatus(value: unknown): value is CollectionGatewayFailureStatus {
  return value === 'failed' || value === 'rate_limited' || value === 'unavailable';
}

/**
 * Reads the stable error code from either the in-process `code` field or the
 * native-messaging `errorCode` field. The extension emits `errorCode`, while
 * desktop `AppError` uses `code`. The desktop bridge also preserves the
 * extension code as `context.extensionErrorCode` when normalizing anti-bot
 * failures, so that nested field is read defensively too.
 */
function readErrorCode(shape: GatewayErrorShape): string | undefined {
  let direct: string | undefined;
  for (const candidate of [shape.code, shape.errorCode]) {
    if (typeof candidate === 'string' && candidate.length > 0) {
      direct = candidate;
      break;
    }
  }

  if (typeof shape.context === 'object' && shape.context !== null) {
    const context = shape.context as Record<string, unknown>;
    for (const key of ['extensionErrorCode', 'errorCode']) {
      const candidate = context[key];
      if (typeof candidate === 'string' && candidate.length > 0) {
        // The desktop bridge normalizes unsupported anti-bot codes to
        // EXTRACTION_FAILED but keeps the precise extension code in context.
        if (
          direct === undefined ||
          direct === 'EXTRACTION_FAILED' ||
          direct === 'CONNECTOR_FAILED'
        ) {
          return candidate;
        }
        return direct;
      }
    }
  }

  return direct;
}

function readFailure(error: unknown): {
  code: string;
  message: string;
  retryable: boolean;
  status: CollectionGatewayFailureStatus;
} {
  if (error instanceof CollectionGatewayError) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      status: error.status,
    };
  }

  if (isRecord(error)) {
    const shape = error as GatewayErrorShape;
    const code = readErrorCode(shape) ?? 'CONNECTOR_FAILED';
    const status = isFailureStatus(shape.status) ? shape.status : statusForCode(code);
    const retryable =
      typeof shape.retryable === 'boolean'
        ? shape.retryable
        : status === 'rate_limited' || status === 'unavailable';
    const message =
      typeof shape.message === 'string' && shape.message.length > 0
        ? shape.message
        : `Collection gateway failed with ${code}.`;
    return { code, message, retryable, status };
  }

  const message =
    typeof error === 'string' && error.length > 0 ? error : 'Collection gateway failed.';
  return {
    code: 'CONNECTOR_FAILED',
    message,
    retryable: false,
    status: 'failed',
  };
}

export interface CollectionFailureContext {
  sourceUrl?: string;
  retrievedAt?: string;
}

/**
 * Maps a gateway rejection to the connector result vocabulary. Unknown errors
 * become `failed`; only explicit rate-limit/disconnect signals are retryable.
 */
export function mapCollectionGatewayFailure(
  connectorId: string,
  error: unknown,
  context: CollectionFailureContext = {},
): ConnectorResult<never> {
  const failure = readFailure(error);
  const source = {
    sourceType: 'marketplace' as const,
    ...(context.sourceUrl === undefined ? {} : { sourceUrl: context.sourceUrl }),
    ...(context.retrievedAt === undefined ? {} : { retrievedAt: context.retrievedAt }),
  };

  switch (failure.status) {
    case 'rate_limited':
      return rateLimited(connectorId, undefined, source);
    case 'unavailable':
      return unavailable(connectorId, failure.message, {
        ...source,
        retryable: failure.retryable,
        metadata: {
          warnings: [`original gateway failure code: ${failure.code}`],
        },
      });
    case 'failed':
      return failed(connectorId, failure.message, {
        ...source,
        code: failure.code,
        retryable: failure.retryable,
      });
  }
}

/** Result shape returned by the desktop `ExtensionGateway.sendTask`. */
export interface CollectTaskSenderResult {
  taskId: string;
  platform: string;
  pageUrl: string;
  records: unknown[];
  extractedAt: string;
  warnings: string[];
  /**
   * Cursor for the next page when the sender aggregates checkpointed chunks.
   * Optional so older desktop gateways remain compatible.
   */
  nextCheckpoint?: string;
}

/** Narrow structural port implemented by the desktop `ExtensionGateway`. */
export interface CollectTaskSender {
  sendTask(input: CollectionGatewayRequest): Promise<CollectTaskSenderResult>;
}

/**
 * Adapts the desktop extension gateway to the connector-facing port. The
 * sender already waits for every result chunk and aggregates them, so this
 * adapter only normalizes the wire shape.
 */
export function createExtensionCollectionGateway(sender: CollectTaskSender): CollectionGateway {
  return {
    async collect(input: CollectionGatewayRequest): Promise<CollectResultPayload> {
      const result = await sender.sendTask(input);
      return {
        taskId: result.taskId,
        platform: result.platform,
        pageUrl: result.pageUrl,
        records: result.records,
        extractedAt: result.extractedAt,
        warnings: result.warnings,
        ...(result.nextCheckpoint === undefined ? {} : { nextCheckpoint: result.nextCheckpoint }),
      };
    },
  };
}
