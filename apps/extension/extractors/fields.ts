/**
 * Field extraction helpers shared by marketplace adapters.
 *
 * The price parser intentionally mirrors the rules in
 * `packages/data-engine/src/normalization/price-parser.ts` instead of importing
 * the data engine into a content script. Keep the two in sync: same currency
 * markers, the same decimal-separator decision, and the same refusal to parse
 * text that carries no currency signal.
 */
import { canonicalizeUrl } from '@product-intelligence/shared';

import type { FieldSelector } from '../adapters/base/selectors.ts';
import { absoluteUrl, attr, parseCount, parseRating, text } from './dom.ts';

export interface ParsedPrice {
  amount: number;
  currency: string;
}

const CURRENCY_CODES = new Set([
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CNY',
  'CAD',
  'AUD',
  'NZD',
  'INR',
  'BRL',
  'MXN',
  'KRW',
  'SEK',
  'NOK',
  'DKK',
  'CHF',
  'PLN',
  'SGD',
  'HKD',
  'TWD',
  'TRY',
  'ZAR',
]);

const SYMBOL_CURRENCIES: Array<[string, string]> = [
  ['US$', 'USD'],
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['A$', 'AUD'],
  ['AU$', 'AUD'],
  ['NZ$', 'NZD'],
  ['R$', 'BRL'],
  ['MX$', 'MXN'],
  ['HK$', 'HKD'],
  ['S$', 'SGD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['¥', 'JPY'],
  ['￥', 'CNY'],
  ['₹', 'INR'],
  ['₩', 'KRW'],
  ['₽', 'RUB'],
  ['₺', 'TRY'],
  ['$', 'USD'],
];

const SEPARATOR_CHARS = /[\s\u00a0\u202f]/g;

function currencyFromCode(value: string): string | undefined {
  const upper = value.toUpperCase();
  for (const code of CURRENCY_CODES) {
    if (new RegExp(`(^|[^A-Z])${code}([^A-Z]|$)`).test(upper)) {
      return code;
    }
  }
  return undefined;
}

function currencyFromSymbol(value: string): string | undefined {
  for (const [symbol, currency] of SYMBOL_CURRENCIES) {
    if (value.includes(symbol)) {
      return currency;
    }
  }
  return undefined;
}

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW']);
const COMMA_DECIMAL_CURRENCIES = new Set(['EUR', 'BRL', 'TRY', 'PLN', 'SEK', 'NOK', 'DKK', 'RUB']);

function decimalSeparatorFor(currency: string): '.' | ',' {
  return COMMA_DECIMAL_CURRENCIES.has(currency) ? ',' : '.';
}

function parseAmount(digits: string, currency: string): number | undefined {
  const cleaned = digits.replace(/[^\d.,]/g, '');
  if (!/\d/.test(cleaned)) {
    return undefined;
  }

  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    const separatorIndex = Math.max(lastDot, lastComma);
    const fraction = cleaned.slice(separatorIndex + 1);
    const integer = cleaned.slice(0, separatorIndex).replace(/[.,]/g, '');

    if (fraction.length === 0 || fraction.length > 4) {
      return undefined;
    }

    const amount = Number(`${integer}.${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  const separatorIndex = Math.max(lastDot, lastComma);
  if (separatorIndex === -1) {
    const amount = Number(cleaned);
    return Number.isFinite(amount) ? amount : undefined;
  }

  const separator = cleaned.charAt(separatorIndex);
  const fraction = cleaned.slice(separatorIndex + 1);
  const groups = cleaned.split(separator);

  if (groups.length > 2) {
    if (groups.slice(1).every((group) => group.length === 3)) {
      const amount = Number(groups.join(''));
      return Number.isFinite(amount) ? amount : undefined;
    }
    return undefined;
  }

  const integer = groups[0] ?? '';

  if (fraction.length === 0) {
    const amount = Number(integer);
    return Number.isFinite(amount) ? amount : undefined;
  }

  if (fraction.length <= 2) {
    const amount = Number(`${integer}.${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  if (fraction.length === 3) {
    if (ZERO_DECIMAL_CURRENCIES.has(currency)) {
      const amount = Number(`${integer}${fraction}`);
      return Number.isFinite(amount) ? amount : undefined;
    }

    if (separator === decimalSeparatorFor(currency)) {
      const amount = Number(`${integer}.${fraction}`);
      return Number.isFinite(amount) ? amount : undefined;
    }

    const amount = Number(`${integer}${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  if (fraction.length > 3 && fraction.length <= 4) {
    const amount = Number(`${integer}.${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  return undefined;
}

/** Parses a marketplace price, refusing text without a currency signal. */
export function parsePrice(raw: string, currencyHint?: string): ParsedPrice | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }

  const value = raw.trim();
  if (value.length === 0) {
    return undefined;
  }

  const normalizedHint = currencyHint?.trim().toUpperCase();
  const hinted =
    normalizedHint !== undefined && CURRENCY_CODES.has(normalizedHint) ? normalizedHint : undefined;

  const code = currencyFromCode(value);
  const symbol = currencyFromSymbol(value);
  const currency = code ?? symbol ?? hinted;

  if (currency === undefined) {
    return undefined;
  }

  const amountText = value
    .replace(/US\$|CA\$|C\$|A\$|AU\$|NZ\$|R\$|MX\$|HK\$|S\$|[€£¥￥₹₩₽₺$]/g, ' ')
    .replace(SEPARATOR_CHARS, ' ')
    .trim();

  if (amountText.includes('-')) {
    return undefined;
  }

  const amount = parseAmount(amountText, currency);

  if (amount === undefined || !Number.isFinite(amount) || amount < 0) {
    return undefined;
  }

  return { amount, currency };
}

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function optionalText(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const collapsed = collapseWhitespace(value);
  return collapsed.length > 0 ? collapsed : undefined;
}

function isEtsyHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'www.etsy.com' || host === 'etsy.com';
}

/**
 * Canonicalizes a listing reference to the stable `/listing/<id>` form so card
 * tracking parameters, slugs and review anchors do not create duplicates.
 */
export function normalizeListingUrl(
  raw: string | null | undefined,
  base?: string | null,
): string | undefined {
  const resolved = absoluteUrl(raw, base);
  if (resolved === undefined) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return undefined;
  }

  if (!isEtsyHost(url.hostname)) {
    return undefined;
  }

  const match = /^\/listing\/(\d+)/.exec(url.pathname);
  return match?.[1] === undefined ? undefined : `https://www.etsy.com/listing/${match[1]}`;
}

/** Canonicalizes a shop reference to `https://www.etsy.com/shop/<slug>`. */
export function normalizeShopUrl(
  raw: string | null | undefined,
  base?: string | null,
): string | undefined {
  const resolved = absoluteUrl(raw, base);
  if (resolved === undefined) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return undefined;
  }

  if (!isEtsyHost(url.hostname)) {
    return undefined;
  }

  const match = /^\/shop\/([^/]+)/.exec(url.pathname);
  const slug = match?.[1];
  return slug === undefined ? undefined : `https://www.etsy.com/shop/${slug}`;
}

/**
 * Removes query strings and fragments from image URLs. Etsy signs image
 * variants with query parameters and those signatures change between page
 * renders; the path alone identifies the asset for our purposes.
 */
export function normalizeImageUrl(
  raw: string | null | undefined,
  base?: string | null,
): string | undefined {
  const resolved = absoluteUrl(raw, base);
  if (resolved === undefined) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(resolved);
  } catch {
    return undefined;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return undefined;
  }

  url.hash = '';
  url.search = '';
  return url.toString();
}

/** Extracts the numeric Etsy listing id from any listing URL shape. */
export function listingExternalIdFromUrl(raw: string | null | undefined): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  return /\/listing\/(\d+)/.exec(raw)?.[1];
}

/** Extracts the shop slug from an Etsy shop URL. */
export function shopExternalIdFromUrl(raw: string | null | undefined): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const match = /\/shop\/([^/?#]+)/.exec(raw);
  const slug = match?.[1];
  if (slug === undefined) {
    return undefined;
  }
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

/** Parses a visible or machine-readable date and normalizes it to ISO-8601. */
export function parseIsoDate(raw: string | null | undefined): string | undefined {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return undefined;
  }
  return new Date(timestamp).toISOString();
}

/** Stable id for records produced by DOM extraction. */
export function buildEntityId(platform: string, kind: string, externalId: string): string {
  return `${platform}-${kind}-${externalId}`;
}

/** Finds the first matching element for a field selector. */
export function findFieldElement(root: ParentNode, field: FieldSelector): Element | null {
  return root.querySelector(field.selector);
}

/**
 * Reads the raw string for a field, honouring an explicit attribute. Returns
 * `undefined` for a missing node or blank value so adapters can distinguish
 * "absent" from a legitimate empty string.
 */
export function readFieldRaw(
  root: ParentNode,
  field: FieldSelector | undefined,
): string | undefined {
  if (field === undefined) {
    return undefined;
  }

  const element = findFieldElement(root, field);
  if (element === null) {
    return undefined;
  }

  const value = field.attribute === undefined ? text(element) : attr(element, field.attribute);
  return value === undefined || value.length === 0 ? undefined : value;
}

export interface ExtractFieldOptions {
  baseUrl?: string | null;
  /** Overrides the default `parseCount` for `transform: 'number'`. */
  numberParser?: (raw: string) => number | undefined;
}

/** Reads a field and applies its declared transform. */
export function extractField(
  root: ParentNode,
  field: FieldSelector,
  options: ExtractFieldOptions = {},
): string | number | undefined {
  const raw = readFieldRaw(root, field);
  if (raw === undefined) {
    return undefined;
  }

  switch (field.transform) {
    case 'url':
      return absoluteUrl(raw, options.baseUrl);
    case 'number':
      return (options.numberParser ?? parseCount)(raw);
    case 'text':
    case undefined:
      return raw;
    default:
      return raw;
  }
}

/**
 * Ratings are often exposed through `aria-label` rather than text, so they get
 * a dedicated reader instead of the generic field transform.
 */
export function readRating(root: ParentNode, field: FieldSelector | undefined): number | undefined {
  if (field === undefined) {
    return undefined;
  }

  const element = findFieldElement(root, field);
  if (element === null) {
    return undefined;
  }

  const raw =
    field.attribute !== undefined
      ? attr(element, field.attribute)
      : (attr(element, 'aria-label') ?? text(element));
  return raw === undefined ? undefined : parseRating(raw);
}

/** Tracks the last-known canonical URL for a captured page. */
export function pageSourceUrl(document: Document): string {
  const canonical = attr(document.querySelector('link[rel="canonical"]'), 'href');
  const resolved = absoluteUrl(canonical, document.baseURI);
  if (resolved !== undefined) {
    return canonicalizeUrl(resolved);
  }

  const url = document.URL;
  if (url && url !== 'about:blank') {
    return canonicalizeUrl(url);
  }

  return '';
}
