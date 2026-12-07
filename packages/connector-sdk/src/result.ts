import type {
  ConnectorError,
  ConnectorMetadata,
  ConnectorResult,
  ConnectorSource,
  ConnectorSourceType,
  ConnectorStatus,
} from './types.ts';

/**
 * Context for a successful or partially successful connector result. The
 * `sourceType` is required so every result declares one of the documented
 * connector categories instead of falling back to an invented default.
 */
export interface ConnectorResultContext {
  sourceType: ConnectorSourceType;
  sourceUrl?: string;
  retrievedAt?: string;
  metadata?: ConnectorMetadata;
}

/**
 * Source context accepted by failure factories, which may not know the
 * category. They require no success data, so a `'marketplace'` fallback keeps
 * the common case ergonomic while still staying inside the documented
 * vocabulary; callers can always pass an explicit type.
 */
export type ConnectorSourceOptions = Omit<ConnectorResultContext, 'sourceType'> & {
  sourceType?: ConnectorSourceType;
};

export type ConnectorUnavailableOptions = ConnectorSourceOptions & {
  /** Temporary unavailability is retryable by default. */
  retryable?: boolean;
};

export type ConnectorFailureOptions = ConnectorSourceOptions & {
  code?: string;
  retryable?: boolean;
};

const DEFAULT_FAILURE_SOURCE_TYPE: ConnectorSourceType = 'marketplace';

function resolveSourceContext(options: ConnectorSourceOptions): ConnectorResultContext {
  const context: ConnectorResultContext = {
    sourceType: options.sourceType ?? DEFAULT_FAILURE_SOURCE_TYPE,
  };
  if (options.sourceUrl !== undefined) {
    context.sourceUrl = options.sourceUrl;
  }
  if (options.retrievedAt !== undefined) {
    context.retrievedAt = options.retrievedAt;
  }
  if (options.metadata !== undefined) {
    context.metadata = options.metadata;
  }
  return context;
}

function buildSource(connectorId: string, context: ConnectorResultContext): ConnectorSource {
  const source: ConnectorSource = {
    connectorId,
    sourceType: context.sourceType,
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
  context: ConnectorResultContext,
): ConnectorResult<T> {
  return buildResult('success', connectorId, data, context);
}

export function partial<T>(
  connectorId: string,
  data: T,
  context: ConnectorResultContext,
): ConnectorResult<T> {
  return buildResult('partial', connectorId, data, context);
}

export function unsupported<T = never>(
  connectorId: string,
  capability: string,
  options: ConnectorFailureOptions = {},
): ConnectorResult<T> {
  return buildResult<T>('unsupported', connectorId, undefined, resolveSourceContext(options), {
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
  return buildResult<T>('unavailable', connectorId, undefined, resolveSourceContext(options), {
    code: 'CONNECTOR_UNAVAILABLE',
    message,
    retryable: options.retryable ?? true,
  });
}

export function rateLimited<T = never>(
  connectorId: string,
  retryAfterMs?: number,
  options: ConnectorSourceOptions = {},
): ConnectorResult<T> {
  const message =
    retryAfterMs === undefined
      ? `Connector "${connectorId}" is rate limited.`
      : `Connector "${connectorId}" is rate limited; retry after ${retryAfterMs}ms.`;
  return buildResult<T>('rate_limited', connectorId, undefined, resolveSourceContext(options), {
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
  return buildResult<T>('failed', connectorId, undefined, resolveSourceContext(options), {
    code: options.code ?? 'CONNECTOR_FAILED',
    message,
    retryable: options.retryable ?? false,
  });
}
