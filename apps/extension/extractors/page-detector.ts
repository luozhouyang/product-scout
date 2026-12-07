import type { CollectAction } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import { etsySelectors } from '../adapters/etsy/selectors';
import { TEMU_SELECTORS } from '../adapters/temu/selectors';
import type { PageContext, PageType, PlatformAdapter } from '../adapters/base/adapter';
import type { AdapterRegistry } from '../adapters/base/registry';

/** Adapter plus page classification for the current tab. */
export interface PageDetection {
  adapter: PlatformAdapter;
  page: PageContext;
}

const ACTIONS_BY_PAGE_TYPE: Record<PageType, CollectAction | undefined> = {
  search: 'search',
  listing: 'listing_detail',
  seller: 'seller_detail',
  reviews: 'reviews',
  unknown: undefined,
};

/**
 * Readiness landmarks per platform/page type.
 *
 * The list deliberately contains the page's container/empty-state markers as
 * well as the adapter's item selectors. A search with zero results (or a
 * listing with no reviews) renders the container but no items; gating only on
 * an item would wait 15s and report a false `EXTRACTION_FAILED` for a valid
 * empty extraction.
 */
const ETSY_TARGETS: Partial<Record<PageType, readonly string[]>> = {
  search: [
    etsySelectors.searchResult.item,
    '[data-search-results]',
    '[data-listing-id]',
    '.v2-listing-card',
    '[data-empty-state]',
    '#content',
    'main',
  ],
  listing: [
    etsySelectors.listing.title.selector,
    '[data-buy-box-region="price"]',
    '[data-empty-state]',
    '#content',
    'main',
  ],
  seller: [
    etsySelectors.shop.name.selector,
    '[data-shop-name]',
    '[data-empty-state]',
    '#content',
    'main',
  ],
  reviews: [
    etsySelectors.reviews.item,
    '[data-reviews-list]',
    '[data-review-id]',
    '[data-empty-state]',
    '#content',
    'main',
  ],
};

const TEMU_TARGETS: Partial<Record<PageType, readonly string[]>> = {
  search: [
    ...TEMU_SELECTORS.search.resultCards,
    '[class*="search-result"]',
    '[class*="empty"]',
    '#main',
    'main',
  ],
  listing: [
    ...TEMU_SELECTORS.product.title,
    '[data-empty-state]',
    '[class*="empty"]',
    '#main',
    'main',
  ],
  seller: [
    ...TEMU_SELECTORS.product.sellerName,
    '[data-empty-state]',
    '[class*="empty"]',
    '#main',
    'main',
  ],
  reviews: [...TEMU_SELECTORS.reviews.cards, '[class*="empty"]', '#main', 'main'],
};

function candidatesFor(selectors: readonly string[] | undefined): string[] {
  return selectors === undefined ? [] : [...selectors];
}

/** Classifies the current page through the adapters, not a URL allow-list. */
export function detectPage(
  registry: AdapterRegistry,
  url: string,
  document: Document,
): PageDetection | undefined {
  return registry.detect(url, document);
}

/** Maps a detected page type to the adapter method that collects it. */
export function actionForPageType(pageType: PageType): CollectAction | undefined {
  return ACTIONS_BY_PAGE_TYPE[pageType];
}

/**
 * Returns the selectors a platform renders once its content is ready.
 *
 * Readiness is page-type specific: a search page is ready when result cards
 * exist, while a listing page is ready when its title exists. The runtime uses
 * these selectors only to wait for a render; it never writes to the page.
 */
export function requiredSelectors(platform: string, pageType: PageType): string[] {
  switch (platform) {
    case 'etsy':
      return candidatesFor(ETSY_TARGETS[pageType]);
    case 'temu':
      return candidatesFor(TEMU_TARGETS[pageType]);
    default:
      return [];
  }
}

export interface DocumentReadyOptions {
  /** Defaults to 10s so a stalled document cannot wedge the content script. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

function isDocumentReady(document: Document): boolean {
  return document.readyState === 'interactive' || document.readyState === 'complete';
}

/**
 * Resolves once the document can be queried for static markup.
 *
 * The content script may run at `loading`; adapters need `interactive` at
 * minimum. A timeout surfaces as a typed extraction failure rather than
 * leaving the overlay in `collecting` forever.
 */
export function waitForDocumentReady(
  document: Document,
  options: DocumentReadyOptions = {},
): Promise<void> {
  if (isDocumentReady(document)) {
    return Promise.resolve();
  }

  const timeoutMs = options.timeoutMs ?? 10_000;
  const signal = options.signal;

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const cleanup = (): void => {
      document.removeEventListener('DOMContentLoaded', handleReady);
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', handleAbort);
    };

    const settle = (error?: AppError): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    };

    const handleReady = (): void => {
      if (isDocumentReady(document)) {
        settle();
      }
    };

    const handleAbort = (): void => {
      settle(new AppError('TASK_CANCELLED', 'Waiting for the document was cancelled'));
    };

    const timer = window.setTimeout(() => {
      settle(
        new AppError('EXTRACTION_FAILED', `Document did not become ready within ${timeoutMs}ms`, {
          retryable: true,
          context: { timeoutMs },
        }),
      );
    }, timeoutMs);

    document.addEventListener('DOMContentLoaded', handleReady);
    signal?.addEventListener('abort', handleAbort, { once: true });

    if (signal?.aborted === true) {
      handleAbort();
    }
  });
}
