import { AppError } from '@product-intelligence/shared';

import type { ExtractionResult, PageContext, PageType, PlatformAdapter } from '../base/adapter';

const PLATFORM = 'etsy';

export const ETSY_URL_PATTERN = 'https://www.etsy.com/*';

/** Classifies an Etsy URL without reading the page. */
export function detectEtsyPageType(url: string): PageType {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unknown';
  }

  if (parsed.hostname !== 'www.etsy.com' && parsed.hostname !== 'etsy.com') {
    return 'unknown';
  }

  const path = parsed.pathname.toLowerCase();
  if (path.includes('/reviews')) {
    return 'reviews';
  }
  if (path.startsWith('/search') || parsed.searchParams.has('search_query')) {
    return 'search';
  }
  if (path.includes('/listing/')) {
    return 'listing';
  }
  if (path.startsWith('/shop/') || path.startsWith('/people/')) {
    return 'seller';
  }
  return 'unknown';
}

function detectPage(url: string, _document: Document): PageContext {
  return {
    platform: PLATFORM,
    url,
    pageType: detectEtsyPageType(url),
    detectedAt: new Date().toISOString(),
  };
}

function notImplemented(operation: string): Promise<never> {
  return Promise.reject(
    new AppError('NOT_IMPLEMENTED', `Etsy ${operation} extraction is implemented in Task 2.1`),
  );
}

/**
 * Etsy adapter shell. Page detection is complete; extraction arrives with the
 * platform adapter tasks (2.1) and keeps this interface.
 */
export const etsyAdapter: PlatformAdapter = {
  platform: PLATFORM,
  detectPage,
  extractSearchResults: (): Promise<ExtractionResult<never>> => notImplemented('search'),
  extractListingDetail: (): Promise<ExtractionResult<never>> => notImplemented('listing'),
  extractReviews: (): Promise<ExtractionResult<never>> => notImplemented('review'),
  extractSellerDetail: (): Promise<ExtractionResult<never>> => notImplemented('seller'),
};
