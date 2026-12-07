/** Normalizes user keywords for matching and deterministic ids. */
export function normalizeKeyword(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Human-readable keyword preserving the caller's casing. */
export function displayKeyword(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeMarket(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed.toUpperCase();
}

/**
 * Stable key used for connector-facing keyword ids. It is intentionally not a
 * database UUID: connectors do not invent persisted entity ids.
 */
export function trendKeywordKey(keyword: string, market: string | undefined): string {
  const marketKey = market === undefined ? 'global' : market.toLowerCase();
  const slug = normalizeKeyword(keyword)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${marketKey}:${slug === '' ? 'unknown' : slug}`;
}
