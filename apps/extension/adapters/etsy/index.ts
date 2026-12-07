import type {
  ListingDetail,
  NormalizedListing,
  NormalizedReview,
  SellerDetail,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import { completeness, mergeTallies, tally, type FieldTally } from '../../extractors/completeness';
import { attr, parseCount, text } from '../../extractors/dom';
import {
  buildEntityId,
  listingExternalIdFromUrl,
  normalizeImageUrl,
  normalizeListingUrl,
  normalizeShopUrl,
  optionalText,
  pageSourceUrl,
  parseIsoDate,
  parsePrice,
  readFieldRaw,
  readRating,
  shopExternalIdFromUrl,
  type ParsedPrice,
} from '../../extractors/fields';
import type { ExtractionResult, PageContext, PageType, PlatformAdapter } from '../base/adapter';
import { etsySelectors } from './selectors';

const PLATFORM = 'etsy';
const EXTRACTION_METHOD = 'dom-selector';

export const ETSY_URL_PATTERN = 'https://www.etsy.com/*';

function isEtsyHost(hostname: string): boolean {
  return hostname.toLowerCase() === 'www.etsy.com';
}

/** Classifies an Etsy URL without reading the page. */
export function detectEtsyPageType(url: string): PageType {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unknown';
  }

  if (!isEtsyHost(parsed.hostname)) {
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

function pageTypeFromDocument(document: Document): PageType {
  const marker = attr(document.querySelector('[data-page]'), 'data-page')?.toLowerCase();
  if (marker === 'search' || marker === 'listing' || marker === 'reviews') {
    return marker;
  }
  if (marker === 'shop' || marker === 'seller') {
    return 'seller';
  }

  if (document.querySelector(etsySelectors.searchResult.item) !== null) {
    return 'search';
  }
  if (document.querySelector(etsySelectors.reviews.item) !== null) {
    return 'reviews';
  }
  if (
    document.querySelector(etsySelectors.listing.title.selector) !== null &&
    document.querySelector('link[rel="canonical"][href*="/listing/"]') !== null
  ) {
    return 'listing';
  }
  if (
    document.querySelector(etsySelectors.shop.name.selector) !== null &&
    document.querySelector('link[rel="canonical"][href*="/shop/"]') !== null
  ) {
    return 'seller';
  }

  return 'unknown';
}

function detectPage(url: string, document: Document): PageContext {
  let pageType = detectEtsyPageType(url);

  if (pageType === 'unknown') {
    try {
      const host = new URL(url).hostname;
      pageType = isEtsyHost(host) ? pageTypeFromDocument(document) : 'unknown';
    } catch {
      pageType = 'unknown';
    }
  }

  return {
    platform: PLATFORM,
    url,
    pageType,
    detectedAt: new Date().toISOString(),
  };
}

function documentBase(document: Document): string {
  const source = pageSourceUrl(document);
  return source.length > 0 ? source : document.baseURI;
}

function currencyHint(document: Document): string | undefined {
  const meta = document.querySelector(
    'meta[property="og:price:currency"], meta[itemprop="priceCurrency"]',
  );
  const metaValue = attr(meta, 'content');
  if (metaValue !== undefined && /^[A-Za-z]{3}$/.test(metaValue)) {
    return metaValue.toUpperCase();
  }

  const element = document.querySelector('[data-currency-code]');
  const code = attr(element, 'data-currency-code');
  return code !== undefined && /^[A-Za-z]{3}$/.test(code) ? code.toUpperCase() : undefined;
}

/**
 * Reads a price field and applies the shared locale-aware parser. Returns
 * `undefined` when the text is absent or carries no currency signal; callers
 * must not replace it with zero.
 */
function readPrice(
  root: ParentNode,
  field: { selector: string; attribute?: string; transform?: 'text' | 'number' | 'url' },
  hint: string | undefined,
): ParsedPrice | undefined {
  const raw = readFieldRaw(root, field);
  if (raw === undefined) {
    return undefined;
  }

  const parsed = parsePrice(raw, hint);
  if (parsed === undefined) {
    return undefined;
  }

  return {
    amount: Math.round(parsed.amount * 100) / 100,
    currency: parsed.currency.toUpperCase(),
  };
}

/**
 * Stops extraction when Etsy serves a captcha, an access-denied page or a
 * bot-check interstitial. The task engine treats the error as terminal for the
 * task rather than trying to bypass the control.
 */
function assertReadablePage(document: Document, pageType: string): void {
  const title = (document.title ?? '').toLowerCase();
  const body = (document.body?.textContent ?? '').toLowerCase().slice(0, 4_000);
  const combined = `${title} ${body}`;

  const captcha =
    document.querySelector(
      '#captcha-container, [data-testid="captcha"], .captcha-container, iframe[src*="captcha"]',
    ) !== null;
  const forbidden =
    document.querySelector('[data-error-code="403"], [data-error-code="429"]') !== null;
  const challenge =
    /just a moment|verify you are human|checking your browser|access denied|403 forbidden|too many requests/.test(
      combined,
    );

  if (captcha || forbidden || challenge) {
    throw new AppError('EXTRACTION_FAILED', 'Etsy returned a blocked or interstitial page', {
      retryable: true,
      context: {
        platform: PLATFORM,
        pageType,
        reason: captcha ? 'captcha' : forbidden ? 'access_denied' : 'challenge',
      },
    });
  }
}

function missingFieldWarnings(
  scope: string,
  fields: ReadonlyArray<readonly [string, unknown]>,
): string[] {
  return fields
    .filter(([, value]) => value === undefined || (Array.isArray(value) && value.length === 0))
    .map(([name]) => `${scope}: missing ${name}`);
}

function sellerRef(shop: string | undefined): { externalId: string; name: string } | undefined {
  return shop === undefined ? undefined : { externalId: shop, name: shop };
}

function collectImages(document: Document, selector: string, base: string): string[] {
  const seen = new Set<string>();
  const images: string[] = [];

  for (const element of document.querySelectorAll(selector)) {
    const raw = attr(element, 'src') ?? attr(element, 'data-src');
    const normalized = normalizeImageUrl(raw, base);
    if (normalized === undefined || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    images.push(normalized);
  }

  return images;
}

function canonicalHref(document: Document): string | undefined {
  return attr(document.querySelector('link[rel="canonical"]'), 'href');
}

function listingIdentity(
  document: Document,
  base: string,
): { url: string | undefined; externalId: string | undefined } {
  const url =
    normalizeListingUrl(canonicalHref(document), base) ?? normalizeListingUrl(document.URL, base);
  const externalId =
    listingExternalIdFromUrl(url) ??
    listingExternalIdFromUrl(canonicalHref(document)) ??
    attr(document.querySelector('[data-listing-id]'), 'data-listing-id');

  return { url, externalId };
}

/**
 * Etsy adapter for search, listing, shop and review pages.
 *
 * Extraction is selector-driven and field-by-field: a missing optional field is
 * omitted with a warning, while blocked pages fail with `EXTRACTION_FAILED`.
 * Nothing is defaulted to zero or an empty string.
 */
export class EtsyAdapter implements PlatformAdapter {
  readonly platform = PLATFORM;

  detectPage(url: string, document: Document): PageContext {
    return detectPage(url, document);
  }

  async extractSearchResults(document: Document): Promise<ExtractionResult<NormalizedListing>> {
    assertReadablePage(document, 'search');

    const extractedAt = new Date().toISOString();
    const sourceUrl = pageSourceUrl(document);
    const base = documentBase(document);
    const hint = currencyHint(document);
    const cards = [...document.querySelectorAll(etsySelectors.searchResult.item)];

    if (cards.length === 0) {
      return {
        data: [],
        sourceUrl,
        extractedAt,
        completeness: 0,
        warnings: ['search: no result cards found; Etsy markup may have changed'],
      };
    }

    const data: NormalizedListing[] = [];
    const warnings: string[] = [];
    const tallies: FieldTally[] = [];

    cards.forEach((card, index) => {
      const scope = `search result ${index + 1}`;
      const title = readFieldRaw(card, etsySelectors.searchResult.title);
      const url = normalizeListingUrl(readFieldRaw(card, etsySelectors.searchResult.url), base);
      const externalId =
        listingExternalIdFromUrl(url) ?? attr(card, 'data-listing-id') ?? undefined;
      const price = readPrice(card, etsySelectors.searchResult.price, hint);
      const shop = readFieldRaw(card, etsySelectors.searchResult.shop);
      const image = normalizeImageUrl(readFieldRaw(card, etsySelectors.searchResult.image), base);
      const rating = readRating(card, etsySelectors.searchResult.rating);
      const reviewCountRaw = readFieldRaw(card, etsySelectors.searchResult.reviewCount);
      const reviewCount = reviewCountRaw === undefined ? undefined : parseCount(reviewCountRaw);

      tallies.push(tally([title, price, url, image, shop, rating, reviewCount]));
      warnings.push(
        ...missingFieldWarnings(scope, [
          ['title', title],
          ['url', url],
          ['external id', externalId],
          ['price', price],
          ['image', image],
          ['shop', shop],
          ['rating', rating],
          ['review count', reviewCount],
        ]),
      );

      if (title === undefined || url === undefined || externalId === undefined) {
        return;
      }

      const seller = sellerRef(shop);
      data.push({
        platform: PLATFORM,
        externalId,
        title,
        url,
        ...(price === undefined ? {} : { price }),
        ...(rating === undefined ? {} : { rating }),
        ...(reviewCount === undefined ? {} : { reviewCount }),
        ...(seller === undefined ? {} : { seller }),
        images: image === undefined ? [] : [image],
        attributes: {},
        source: {
          sourceUrl: sourceUrl.length > 0 ? sourceUrl : url,
          collectedAt: extractedAt,
          extractionMethod: EXTRACTION_METHOD,
        },
      });
    });

    const total = mergeTallies(tallies);
    return {
      data,
      sourceUrl,
      extractedAt,
      completeness: completeness(total.required, total.present),
      warnings,
    };
  }

  async extractListingDetail(document: Document): Promise<ExtractionResult<ListingDetail>> {
    assertReadablePage(document, 'listing');

    const extractedAt = new Date().toISOString();
    const sourceUrl = pageSourceUrl(document);
    const base = documentBase(document);
    const hint = currencyHint(document);
    const { url, externalId } = listingIdentity(document, base);
    const title = readFieldRaw(document, etsySelectors.listing.title);
    const warnings: string[] = [];

    warnings.push(
      ...missingFieldWarnings('listing', [
        ['title', title],
        ['url', url],
        ['external id', externalId],
      ]),
    );

    if (title === undefined || url === undefined || externalId === undefined) {
      return {
        data: [],
        sourceUrl,
        extractedAt,
        completeness: 0,
        warnings,
      };
    }

    const price = readPrice(document, etsySelectors.listing.price, hint);
    const description = optionalText(readFieldRaw(document, etsySelectors.listing.description));
    const images = collectImages(document, etsySelectors.listing.images.selector, base);
    const sellerElement = document.querySelector(etsySelectors.listing.seller.selector);
    const sellerName = optionalText(text(sellerElement));
    const sellerUrl = normalizeShopUrl(attr(sellerElement, 'href'), base);
    const sellerExternalId =
      shopExternalIdFromUrl(sellerUrl) ?? shopExternalIdFromUrl(attr(sellerElement, 'href'));
    const seller =
      sellerExternalId === undefined
        ? undefined
        : {
            externalId: sellerExternalId,
            ...(sellerName === undefined ? {} : { name: sellerName }),
          };
    const rating = readRating(document, etsySelectors.listing.rating);
    const reviewCountRaw = readFieldRaw(document, etsySelectors.listing.reviewCount);
    const reviewCount = reviewCountRaw === undefined ? undefined : parseCount(reviewCountRaw);
    const category = optionalText(readFieldRaw(document, etsySelectors.listing.category));

    warnings.push(
      ...missingFieldWarnings('listing', [
        ['price', price],
        ['description', description],
        ['images', images],
        ['seller', seller],
        ['rating', rating],
        ['review count', reviewCount],
        ['category', category],
      ]),
    );

    const total = tally([title, price, description, images, seller, rating, reviewCount, category]);

    const detail: ListingDetail = {
      id: buildEntityId(PLATFORM, 'listing', externalId),
      platform: PLATFORM,
      externalId,
      url,
      title,
      ...(description === undefined ? {} : { description }),
      ...(price === undefined ? {} : { price: price.amount, currency: price.currency }),
      ...(seller === undefined ? {} : { seller }),
      ...(sellerExternalId === undefined
        ? {}
        : { sellerId: buildEntityId(PLATFORM, 'seller', sellerExternalId) }),
      ...(rating === undefined ? {} : { rating }),
      ...(reviewCount === undefined ? {} : { reviewCount }),
      ...(category === undefined ? {} : { category }),
      imageUrls: images,
      images,
      attributes: {},
      firstSeenAt: extractedAt,
      lastSeenAt: extractedAt,
    };

    return {
      data: [detail],
      sourceUrl: sourceUrl.length > 0 ? sourceUrl : url,
      extractedAt,
      completeness: completeness(total.required, total.present),
      warnings,
    };
  }

  async extractSellerDetail(document: Document): Promise<ExtractionResult<SellerDetail>> {
    assertReadablePage(document, 'shop');

    const extractedAt = new Date().toISOString();
    const sourceUrl = pageSourceUrl(document);
    const base = documentBase(document);
    const name = optionalText(readFieldRaw(document, etsySelectors.shop.name));
    const shopUrl =
      normalizeShopUrl(canonicalHref(document), base) ?? normalizeShopUrl(document.URL, base);
    const externalId =
      shopExternalIdFromUrl(shopUrl) ?? shopExternalIdFromUrl(canonicalHref(document)) ?? name;
    const country = optionalText(readFieldRaw(document, etsySelectors.shop.country));
    const listingCountRaw = readFieldRaw(document, etsySelectors.shop.listingCount);
    const listingCount = listingCountRaw === undefined ? undefined : parseCount(listingCountRaw);
    const rating = readRating(document, etsySelectors.shop.rating);
    const warnings = missingFieldWarnings('shop', [
      ['name', name],
      ['external id', externalId],
      ['country', country],
      ['listing count', listingCount],
      ['rating', rating],
    ]);

    if (externalId === undefined) {
      return { data: [], sourceUrl, extractedAt, completeness: 0, warnings };
    }

    const total = tally([name, country, listingCount, rating]);
    const detail: SellerDetail = {
      id: buildEntityId(PLATFORM, 'seller', externalId),
      platform: PLATFORM,
      externalId,
      ...(name === undefined ? {} : { name }),
      ...(country === undefined ? {} : { country }),
      ...(shopUrl === undefined ? {} : { shopUrl }),
      ...(listingCount === undefined ? {} : { listingCount }),
      ...(rating === undefined ? {} : { rating }),
      metadata: {},
    };

    return {
      data: [detail],
      sourceUrl: sourceUrl.length > 0 ? sourceUrl : (shopUrl ?? ''),
      extractedAt,
      completeness: completeness(total.required, total.present),
      warnings,
    };
  }

  async extractReviews(document: Document): Promise<ExtractionResult<NormalizedReview>> {
    assertReadablePage(document, 'reviews');

    const extractedAt = new Date().toISOString();
    const sourceUrl = pageSourceUrl(document);
    const base = documentBase(document);
    const listing = listingIdentity(document, base);
    const items = [...document.querySelectorAll(etsySelectors.reviews.item)];

    if (listing.externalId === undefined) {
      return {
        data: [],
        sourceUrl,
        extractedAt,
        completeness: 0,
        warnings: ['reviews: cannot determine the listing id for these reviews'],
      };
    }

    if (items.length === 0) {
      return {
        data: [],
        sourceUrl,
        extractedAt,
        completeness: 0,
        warnings: ['reviews: no review cards found; Etsy markup may have changed'],
      };
    }

    const data: NormalizedReview[] = [];
    const warnings: string[] = [];
    const tallies: FieldTally[] = [];

    items.forEach((item, index) => {
      const scope = `review ${index + 1}`;
      const rating = readRating(item, etsySelectors.reviews.rating);
      const content = optionalText(readFieldRaw(item, etsySelectors.reviews.content));
      const dateRaw = readFieldRaw(item, etsySelectors.reviews.date);
      const createdAt = parseIsoDate(dateRaw);
      const externalId = attr(item, 'data-review-id') ?? undefined;

      tallies.push(tally([rating, content, createdAt]));
      warnings.push(
        ...missingFieldWarnings(scope, [
          ['rating', rating],
          ['content', content],
          ['date', createdAt],
          ['review id', externalId],
        ]),
      );

      if (
        rating === undefined ||
        content === undefined ||
        createdAt === undefined ||
        externalId === undefined
      ) {
        return;
      }

      data.push({
        id: buildEntityId(PLATFORM, 'review', externalId),
        listingId: listing.externalId as string,
        externalId,
        rating,
        content,
        createdAt,
        collectedAt: extractedAt,
      });
    });

    const total = mergeTallies(tallies);
    return {
      data,
      sourceUrl,
      extractedAt,
      completeness: completeness(total.required, total.present),
      warnings,
    };
  }
}

/** Adapter instance registered by the extension's built-in registry. */
export const etsyAdapter: PlatformAdapter = new EtsyAdapter();
