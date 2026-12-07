import { AppError } from '@product-intelligence/shared';

import type { ExtractionResult, PageContext, PageType, PlatformAdapter } from '../base/adapter';

const PLATFORM = 'temu';

export const TEMU_URL_PATTERN = 'https://www.temu.com/*';

/** Classifies a Temu URL without reading the page. */
export function detectTemuPageType(url: string): PageType {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unknown';
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'temu.com' && !hostname.endsWith('.temu.com')) {
    return 'unknown';
  }

  const path = parsed.pathname.toLowerCase();
  if (path.includes('/reviews')) {
    return 'reviews';
  }
  if (path.startsWith('/search') || parsed.searchParams.has('search_key')) {
    return 'search';
  }
  if (path.includes('/goods/') || path.includes('/product/') || path.includes('-g-')) {
    return 'listing';
  }
  if (path.startsWith('/store/') || path.startsWith('/shop/') || path.startsWith('/mall/')) {
    return 'seller';
  }
  return 'unknown';
}

function detectPage(url: string, _document: Document): PageContext {
  return {
    platform: PLATFORM,
    url,
    pageType: detectTemuPageType(url),
    detectedAt: new Date().toISOString(),
  };
}

function notImplemented(operation: string): Promise<never> {
  return Promise.reject(
    new AppError('NOT_IMPLEMENTED', `Temu ${operation} extraction is implemented in Task 2.2`),
  );
}

/**
 * Temu adapter shell. Page detection is complete; extraction arrives with the
 * platform adapter tasks (2.2) and keeps this interface.
 */
export const temuAdapter: PlatformAdapter = {
  platform: PLATFORM,
  detectPage,
  extractSearchResults: (): Promise<ExtractionResult<never>> => notImplemented('search'),
  extractListingDetail: (): Promise<ExtractionResult<never>> => notImplemented('listing'),
  extractReviews: (): Promise<ExtractionResult<never>> => notImplemented('review'),
  extractSellerDetail: (): Promise<ExtractionResult<never>> => notImplemented('seller'),
};
