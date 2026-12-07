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
 * Readiness gate per platform/page type.
 *
 * The positive set contains only real content (adapter item/detail selectors)
 * or explicit empty/error markers. Generic page shells (`main`, `#content`,
 * `#main`) are deliberately excluded: matching them would let a not-yet-
 * hydrated page be extracted as a silent empty success. A shell-only page keeps
 * waiting until items or an explicit empty state renders.
 */
const ETSY_CONTENT: Partial<Record<PageType, readonly string[]>> = {
  search: [etsySelectors.searchResult.item],
  listing: [
    'h1[data-buy-box-listing-title]',
    'h1.wt-text-body-01',
    '[data-buy-box-region="price"]',
    '[data-listing-id]',
  ],
  seller: [
    'h1.wt-text-heading-01',
    '[data-shop-name]',
    '[data-shop-country]',
    '[data-listing-count]',
  ],
  reviews: [
    '[data-reviews-list] li[data-review-id]',
    'ul.reviews-list li.review',
    '[data-review-id]',
  ],
};

const TEMU_CONTENT: Partial<Record<PageType, readonly string[]>> = {
  search: [...TEMU_SELECTORS.search.resultCards],
  listing: [
    '[data-testid="product-title"]',
    '[data-testid="product-name"]',
    '[data-testid="product-price"]',
    '[data-price]',
    '[class*="product-title"]',
    '[class*="product-name"]',
  ],
  seller: ['[data-seller-name]', '[class*="seller-name"]', 'a[href*="/store/"]'],
  reviews: [...TEMU_SELECTORS.reviews.cards],
};

/** Explicit "the page rendered and has nothing to collect" markers. */
const EMPTY_STATE_SELECTORS: readonly string[] = [
  '[data-empty-state]',
  '[data-empty-results]',
  '[data-testid="empty-state"]',
  '[data-testid="no-results"]',
  '[data-testid*="empty"]',
  '[data-testid*="no-result"]',
  '[class*="empty-state"]',
  '[class*="no-results"]',
  '[class*="no-result"]',
  '[aria-label*="no results" i]',
  '[aria-label*="no items" i]',
];

/** Explicit rendered-error markers; the adapter then produces the typed error. */
const ERROR_STATE_SELECTORS: readonly string[] = [
  '[data-error-code]',
  '[data-testid*="error"]',
  '[class*="error-page"]',
  '[class*="blocked-page"]',
];

function candidatesFor(selectors: readonly string[] | undefined): string[] {
  return selectors === undefined ? [] : [...selectors];
}

function contentSelectors(platform: string, pageType: PageType): string[] {
  if (pageType === 'unknown') {
    return [];
  }
  switch (platform) {
    case 'etsy':
      return candidatesFor(ETSY_CONTENT[pageType]);
    case 'temu':
      return candidatesFor(TEMU_CONTENT[pageType]);
    default:
      return [];
  }
}

/**
 * Returns the selectors that prove a page has rendered its content.
 *
 * A ready page either contains adapter-collectable content or an explicit
 * empty/error state. This makes zero-result searches and listings with no
 * reviews valid empty extractions without accepting a bare page shell.
 */
export function requiredSelectors(platform: string, pageType: PageType): string[] {
  if (pageType === 'unknown') {
    return [];
  }
  return [
    ...new Set([
      ...contentSelectors(platform, pageType),
      ...EMPTY_STATE_SELECTORS,
      ...ERROR_STATE_SELECTORS,
    ]),
  ];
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
