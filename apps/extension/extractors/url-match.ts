import { canonicalizeUrl } from '@product-intelligence/shared';

/** Params that change which page is shown; a redirect must not silently change them. */
const PAGINATION_PARAMS = new Set(['page', 'pg', 'p', 'offset', 'cursor', 'start']);
const TRACKING_PARAMS = new Set(['gclid', 'fbclid']);

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return TRACKING_PARAMS.has(lower) || lower.startsWith('utm_');
}

function normalizedPath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

function stripTracking(url: URL): void {
  for (const key of [...url.searchParams.keys()]) {
    if (isTrackingParam(key)) {
      url.searchParams.delete(key);
    }
  }
}

/**
 * Tolerant document matcher for `pi.collect` provenance.
 *
 * Mirrors `task-engine/page-runtime.ts#isSameNavigationTarget`: same
 * protocol/host/path, every requested query parameter still present, and every
 * pagination parameter unchanged. Extra redirect params are allowed, and
 * tracking params are ignored on both sides. This keeps benign redirects and
 * tracking rewrites from being rejected while still catching a genuinely
 * different document (a stale tab).
 */
export function isSameDocumentTarget(requested: string, actual: string): boolean {
  if (requested === actual || canonicalizeUrl(requested) === canonicalizeUrl(actual)) {
    return true;
  }

  let expected: URL;
  let observed: URL;
  try {
    expected = new URL(requested);
    observed = new URL(actual);
  } catch {
    return false;
  }

  if (
    expected.protocol !== observed.protocol ||
    expected.hostname.toLowerCase() !== observed.hostname.toLowerCase() ||
    normalizedPath(expected.pathname) !== normalizedPath(observed.pathname)
  ) {
    return false;
  }

  stripTracking(expected);
  stripTracking(observed);

  for (const [key, value] of expected.searchParams) {
    if (observed.searchParams.get(key) !== value) {
      return false;
    }
  }
  for (const key of PAGINATION_PARAMS) {
    if (expected.searchParams.get(key) !== observed.searchParams.get(key)) {
      return false;
    }
  }

  return true;
}
