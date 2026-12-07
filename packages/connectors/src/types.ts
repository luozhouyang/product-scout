import type { ConnectorRateLimit } from '@product-intelligence/connector-sdk';

/** Minimal `fetch` shape so tests can inject a deterministic response. */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Runtime options shared by the fixture-backed connectors. */
export interface ConnectorRuntimeOptions {
  /** Defaults to the global `fetch`. */
  fetch?: FetchLike;
  /** Injectable clock so `retrievedAt`/`collectedAt` stay deterministic in tests. */
  now?: () => Date;
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number;
  /** Override the connector's documented rate-limit hint. */
  rateLimit?: ConnectorRateLimit;
}

/**
 * Capabilities declared by the trend connectors. `TrendConnector` in the SDK
 * has no capability block, so this is exposed as an extra structural field.
 */
export interface TrendConnectorCapabilities {
  searchKeywords: boolean;
  getTrendHistory: boolean;
}
