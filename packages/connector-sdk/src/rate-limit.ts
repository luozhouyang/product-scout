/** Rate limit metadata declared by a connector (architecture §7.1). */
export interface ConnectorRateLimit {
  requestsPerMinute: number;
  burst: number;
  /** Hint from the remote source, in milliseconds. */
  retryAfterMs?: number;
}

const MILLISECONDS_PER_MINUTE = 60_000;

/**
 * Computes how long to wait before retrying a rate-limited request. An explicit
 * `retryAfterMs` wins; otherwise the minimum interval implied by
 * `requestsPerMinute` is used. `attempt` (1-based) applies linear backoff.
 */
export function computeRetryDelayMs(rateLimit: ConnectorRateLimit, attempt = 1): number {
  const retryAfterMs = rateLimit.retryAfterMs;
  const baseDelayMs =
    retryAfterMs !== undefined && retryAfterMs >= 0
      ? retryAfterMs
      : Math.ceil(MILLISECONDS_PER_MINUTE / Math.max(1, rateLimit.requestsPerMinute));
  const normalizedAttempt = Number.isFinite(attempt) ? Math.max(1, Math.trunc(attempt)) : 1;
  return baseDelayMs * normalizedAttempt;
}
