import {
  failed,
  rateLimited,
  unavailable,
  type ConnectorResult,
  type ConnectorSourceType,
} from '@product-intelligence/connector-sdk';
import { JsonValueSchema, type JsonValue } from '@product-intelligence/contracts';

import type { FetchLike } from './types.ts';

const DEFAULT_TIMEOUT_MS = 15_000;

export type FetchJsonOutcome =
  | { kind: 'ok'; value: JsonValue; url: string }
  | { kind: 'rate_limited'; url: string; retryAfterMs?: number }
  | { kind: 'unavailable'; url: string; message: string; retryable: boolean }
  | { kind: 'failed'; url: string; code: string; message: string; retryable: boolean };

export type FetchJsonFailure = Exclude<FetchJsonOutcome, { kind: 'ok' }>;

/** Parses a JSON response body and validates it as a JSON value. */
export function parseJsonValue(text: string): JsonValue | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = JsonValueSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseRetryAfter(header: string | null, nowMs: number): number | undefined {
  if (header === null || header.trim() === '') {
    return undefined;
  }

  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) {
    return undefined;
  }
  // Use the injected clock so absolute HTTP-date hints remain deterministic.
  return Math.max(0, timestamp - nowMs);
}

/**
 * Fetches JSON with consistent status mapping. Callers still validate the
 * payload shape; this only separates transport/HTTP failures from a body that
 * was received successfully.
 */
export async function fetchJson(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  now: () => Date = () => new Date(),
): Promise<FetchJsonOutcome> {
  let response: Response;
  try {
    const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
    response = await fetchImpl(url, { ...init, signal });
  } catch (error) {
    return {
      kind: 'unavailable',
      url,
      message: `Request to the data source failed: ${errorMessage(error)}`,
      retryable: true,
    };
  }

  const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'), now().getTime());

  if (response.status === 429) {
    return retryAfterMs === undefined
      ? { kind: 'rate_limited', url }
      : { kind: 'rate_limited', url, retryAfterMs };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      kind: 'failed',
      url,
      code: 'CONNECTOR_AUTH_FAILED',
      message: `The data source rejected the connector credentials (HTTP ${response.status}).`,
      retryable: false,
    };
  }

  if (response.status >= 500) {
    return {
      kind: 'unavailable',
      url,
      message: `The data source is temporarily unavailable (HTTP ${response.status}).`,
      retryable: true,
    };
  }

  if (!response.ok) {
    return {
      kind: 'failed',
      url,
      code: 'CONNECTOR_HTTP_ERROR',
      message: `The data source returned HTTP ${response.status}.`,
      retryable: false,
    };
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    return {
      kind: 'failed',
      url,
      code: 'INVALID_RESPONSE',
      message: `The data source response body could not be read: ${errorMessage(error)}`,
      retryable: false,
    };
  }

  const value = parseJsonValue(text);
  if (value === undefined) {
    return {
      kind: 'failed',
      url,
      code: 'INVALID_RESPONSE',
      message: 'The data source returned a body that is not valid JSON.',
      retryable: false,
    };
  }

  return { kind: 'ok', value, url };
}

/** Maps a transport/HTTP failure onto the shared `ConnectorResult` model. */
export function mapHttpFailure<T>(
  connectorId: string,
  sourceType: ConnectorSourceType,
  retrievedAt: string,
  outcome: FetchJsonFailure,
): ConnectorResult<T> {
  const context = {
    sourceType,
    sourceUrl: outcome.url,
    retrievedAt,
  } as const;

  switch (outcome.kind) {
    case 'rate_limited':
      return rateLimited<T>(connectorId, outcome.retryAfterMs, context);
    case 'unavailable':
      return unavailable<T>(connectorId, outcome.message, {
        ...context,
        retryable: outcome.retryable,
      });
    case 'failed':
      return failed<T>(connectorId, outcome.message, {
        ...context,
        code: outcome.code,
        retryable: outcome.retryable,
      });
  }
}

/** A non-retryable failure for a response that did not match the schema. */
export function invalidResponse<T>(
  connectorId: string,
  sourceType: ConnectorSourceType,
  sourceUrl: string,
  retrievedAt: string,
  message: string,
): ConnectorResult<T> {
  return failed<T>(connectorId, message, {
    sourceType,
    sourceUrl,
    retrievedAt,
    code: 'INVALID_RESPONSE',
    retryable: false,
  });
}
