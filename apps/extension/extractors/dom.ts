/**
 * Small DOM helpers shared by marketplace extractors.
 *
 * They are deliberately forgiving: captured pages can be incomplete, localized
 * or mid-render, so a missing node yields `undefined` instead of throwing. The
 * adapter above decides whether a missing field is a warning or fatal.
 */

/** Collapses runs of whitespace and returns the trimmed text content. */
export function text(element: Element | null | undefined): string {
  if (element === null || element === undefined) {
    return '';
  }
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Reads a trimmed attribute, or `undefined` when the node/value is absent. */
export function attr(element: Element | null | undefined, name: string): string | undefined {
  if (element === null || element === undefined) {
    return undefined;
  }
  const value = element.getAttribute(name);
  if (value === null) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Resolves a possibly relative URL. Returns `undefined` for empty input or
 * when a relative reference has no usable base.
 */
export function absoluteUrl(
  raw: string | null | undefined,
  base?: string | null | undefined,
): string | undefined {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return undefined;
  }

  try {
    const url =
      base === undefined || base === null || base.length === 0
        ? new URL(value)
        : new URL(value, base);
    return url.toString();
  } catch {
    return undefined;
  }
}

const COUNT_PATTERN = /(\d[\d.,\s]*)\s*([kmKM])?/;

/**
 * Parses a human count such as `1,284`, `(2,031)`, `1.2k` or `3M`.
 * Returns `undefined` rather than `0` when no digits are present.
 */
export function parseCount(raw: string | null | undefined): number | undefined {
  const value = raw?.replace(/\u00a0/g, ' ').trim();
  if (value === undefined || value.length === 0) {
    return undefined;
  }

  const match = COUNT_PATTERN.exec(value);
  if (match === null) {
    return undefined;
  }

  const digits = match[1]?.replace(/\s/g, '') ?? '';
  const suffix = match[2]?.toLowerCase();
  let amount: number;

  if (suffix === 'k' || suffix === 'm') {
    const numeric = Number(digits.replace(/,/g, ''));
    if (!Number.isFinite(numeric)) {
      return undefined;
    }
    amount = numeric * (suffix === 'k' ? 1_000 : 1_000_000);
  } else {
    const numeric = Number(digits.replace(/[.,]/g, ''));
    if (!Number.isFinite(numeric)) {
      return undefined;
    }
    amount = numeric;
  }

  const rounded = Math.round(amount);
  return Number.isFinite(rounded) && rounded >= 0 ? rounded : undefined;
}

const RATING_PATTERN = /\d+(?:[.,]\d+)?/;

/**
 * Parses a rating from text such as `4.9 out of 5 stars` or `4,9`.
 * Values outside the 0–5 range are rejected instead of being clamped.
 */
export function parseRating(raw: string | null | undefined): number | undefined {
  const value = raw?.trim();
  if (value === undefined || value.length === 0) {
    return undefined;
  }

  const match = RATING_PATTERN.exec(value);
  if (match === null) {
    return undefined;
  }

  const rating = Number(match[0].replace(',', '.'));
  if (!Number.isFinite(rating) || rating < 0 || rating > 5) {
    return undefined;
  }

  return Math.round(rating * 10) / 10;
}
