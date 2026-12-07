const TRACKING_PARAMS = new Set(['gclid', 'fbclid']);
const TRACKING_PREFIXES = ['utm_'];

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return TRACKING_PARAMS.has(lower) || TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Normalizes a URL for de-duplication: drops the fragment and marketing
 * parameters (`utm_*`, `gclid`, `fbclid`) while preserving business query
 * parameters. Invalid URLs are returned unchanged so callers can still store
 * raw input.
 */
export function canonicalizeUrl(raw: string): string {
  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    return raw;
  }

  url.hash = '';

  for (const key of [...url.searchParams.keys()]) {
    if (isTrackingParam(key)) {
      url.searchParams.delete(key);
    }
  }

  return url.toString();
}
