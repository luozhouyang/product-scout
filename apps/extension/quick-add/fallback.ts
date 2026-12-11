import { parseMarketplaceListing } from '@product-scout/contracts';

/** Warns that the record was reconstructed instead of fully extracted. */
export const QUICK_FALLBACK_WARNING = '页面结构未完全识别，已使用 URL 与基础信息保存';

export interface FallbackCandidate {
  title?: string | undefined;
  imageUrl?: string | undefined;
}

export interface FallbackRecordInput {
  platform: 'etsy' | 'temu';
  externalId: string;
  /** Canonical listing URL derived from the target, never the grid page. */
  url: string;
  /** Ordered sources; earlier entries are more specific. */
  candidates: readonly FallbackCandidate[];
}

export interface QuickFallbackRecord {
  platform: 'etsy' | 'temu';
  externalId: string;
  url: string;
  title: string;
  images?: string[];
}

export interface QuickFallbackResult {
  record: QuickFallbackRecord;
  warning: string;
}

const GENERIC_TITLES = new Set([
  'etsy',
  'etsy.com',
  'temu',
  'temu.com',
  'www.etsy.com',
  'www.temu.com',
  'just a moment...',
  'access denied',
  '403 forbidden',
]);

function collapse(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

/** Strips marketplace suffixes that would otherwise become the product title. */
function cleanTitle(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  let title = collapse(value);
  title = title.replace(/\s*[|·•\-–—]\s*(?:Etsy|Temu)\s*$/iu, '').trim();
  title = title.replace(/^(?:Etsy|Temu)\s*[|·•\-–—]\s*/iu, '').trim();
  if (title.length < 3 || GENERIC_TITLES.has(title.toLowerCase())) {
    return undefined;
  }
  return title.slice(0, 500);
}

/** Reads the human-readable slug that follows `/listing/<id>/`. */
function titleFromUrl(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const segments = url.pathname.split('/').filter((segment) => segment.length > 0);
  const listingIndex = segments.findIndex((segment) => segment.toLowerCase() === 'listing');
  if (listingIndex < 0) {
    return undefined;
  }
  const slug = segments[listingIndex + 2];
  if (slug === undefined) {
    return undefined;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    decoded = slug;
  }
  const words = collapse(decoded.replace(/[-_]+/gu, ' '));
  if (words.length < 3) {
    return undefined;
  }
  return `${words[0]?.toUpperCase() ?? ''}${words.slice(1)}`.slice(0, 500);
}

function httpsImage(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Builds a minimal, schema-valid record when the page DOM is unknown or the
 * adapter cannot read it. The marketplace URL always identifies the product,
 * so a URL-derived record is still better than discarding the add entirely.
 */
export function buildFallbackQuickRecord(input: FallbackRecordInput): QuickFallbackResult {
  const target = parseMarketplaceListing(input.url);
  if (target === undefined || target.externalId !== input.externalId) {
    throw new Error('fallback requires a canonical marketplace listing URL');
  }

  let title: string | undefined;
  let imageUrl: string | undefined;
  for (const candidate of input.candidates) {
    title = title ?? cleanTitle(candidate.title);
    imageUrl = imageUrl ?? httpsImage(candidate.imageUrl);
  }
  title = title ?? titleFromUrl(input.url) ?? `Listing ${input.externalId}`;

  const record: QuickFallbackRecord = {
    platform: input.platform,
    externalId: input.externalId,
    url: target.canonicalUrl,
    title,
    ...(imageUrl === undefined ? {} : { images: [imageUrl] }),
  };
  return { record, warning: QUICK_FALLBACK_WARNING };
}
