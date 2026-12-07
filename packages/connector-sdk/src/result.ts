import type {
  ConnectorError,
  ConnectorMetadata,
  ConnectorResult,
  ConnectorSource,
  ConnectorStatus,
} from './types.ts';

/**
 * Shared options for connector result factories. `sourceType` defaults to
 * `'connector'`; callers should pass `'marketplace'`, `'trend'`, `'sourcing'`
 * or `'consumer_research'` to describe the data source accurately.
 */
export interface ConnectorResultContext {
  sourceType?: string;
  sourceUrl?: string;
  retrievedAt?: string;
  metadata?: ConnectorMetadata;
}

export interface ConnectorUnavailableOptions extends ConnectorResultContext {
  /** Temporary unavailability is retryable by default. */
  retryable?: boolean;
}

export interface ConnectorFailureOptions extends ConnectorResultContext {
  code?: string;
  retryable?: boolean;
}

const DEFAULT_SOURCE_TYPE = 'connector';

function buildSource(connectorId: string, context: ConnectorResultContext): ConnectorSource {
  const source: ConnectorSource = {
    connectorId,
    sourceType: context.sourceType ?? DEFAULT_SOURCE_TYPE,
    retrievedAt: context.retrievedAt ?? new Date().toISOString(),
  };
  if (context.sourceUrl !== undefined) {
    source.sourceUrl = context.sourceUrl;
  }
  return source;
}

function buildResult<T>(
  status: ConnectorStatus,
  connectorId: string,
  data: T | undefined,
  context: ConnectorResultContext,
  error?: ConnectorError,
): ConnectorResult<T> {
  return {
    status,
    data,
    source: buildSource(connectorId, context),
    metadata: context.metadata,
    error,
  };
}

export function success<T>(
  connectorId: string,
  data: T,
  context: ConnectorResultContext = {},
): ConnectorResult<T> {
  return buildResult('success', connectorId, data, context);
}

export function partial<T>(
  connectorId: string,
  data: T,
  context: ConnectorResultContext = {},
): ConnectorResult<T> {
  return buildResult('partial', connectorId, data, context);
}

export function unsupported<T = never>(
  connectorId: string,
  capability: string,
  context: ConnectorResultContext = {},
): ConnectorResult<T> {
  return buildResult<T>('unsupported', connectorId, undefined, context, {
    code: 'CONNECTOR_UNSUPPORTED',
    message: `Connector "${connectorId}" does not support ${capability}.`,
    retryable: false,
  });
}

export function unavailable<T = never>(
  connectorId: string,
  message = `Connector "${connectorId}" is temporarily unavailable.`,
  options: ConnectorUnavailableOptions = {},
): ConnectorResult<T> {
  return buildResult<T>('unavailable', connectorId, undefined, options, {
    code: 'CONNECTOR_UNAVAILABLE',
    message,
    retryable: options.retryable ?? true,
  });
}

export function rateLimited<T = never>(
  connectorId: string,
  retryAfterMs?: number,
  context: ConnectorResultContext = {},
): ConnectorResult<T> {
  const message =
    retryAfterMs === undefined
      ? `Connector "${connectorId}" is rate limited.`
      : `Connector "${connectorId}" is rate limited; retry after ${retryAfterMs}ms.`;
  return buildResult<T>('rate_limited', connectorId, undefined, context, {
    code: 'RATE_LIMITED',
    message,
    retryable: true,
  });
}

export function failed<T = never>(
  connectorId: string,
  message: string,
  options: ConnectorFailureOptions = {},
): ConnectorResult<T> {
  return buildResult<T>('failed', connectorId, undefined, options, {
    code: options.code ?? 'CONNECTOR_FAILED',
    message,
    retryable: options.retryable ?? false,
  });
}
