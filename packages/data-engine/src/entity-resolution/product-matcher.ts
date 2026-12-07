import type { ProductMatch } from '@product-intelligence/contracts';
import { newId } from '@product-intelligence/shared';

/**
 * Product matching v1 (entity resolution).
 *
 * - The same external id on either platform is treated as the same product.
 * - Otherwise a title token Jaccard >= 0.55 or an attribute similarity >= 0.7
 *   yields `similar_product`.
 * - Anything below the thresholds is intentionally not matched.
 */

export const TITLE_JACCARD_THRESHOLD = 0.55;
export const ATTRIBUTE_SIMILARITY_THRESHOLD = 0.7;

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'de',
  'for',
  'from',
  'in',
  'is',
  'la',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

export interface MatchCandidate {
  /** Listing surrogate id (database id). */
  id?: string;
  listingId?: string;
  platform?: string;
  externalId: string;
  title: string;
  attributes?: Record<string, unknown>;
}

export function tokenizeTitle(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export function titleJaccard(sourceTitle: string, targetTitle: string): number {
  const source = new Set(tokenizeTitle(sourceTitle));
  const target = new Set(tokenizeTitle(targetTitle));

  if (source.size === 0 || target.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const token of source) {
    if (target.has(token)) {
      intersection += 1;
    }
  }

  const union = source.size + target.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function normalizeAttributeValue(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value.trim().toLowerCase();
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value) && value.every((item) => typeof item !== 'object')) {
    return [...value]
      .map((item) => String(item).trim().toLowerCase())
      .sort()
      .join('|');
  }
  return undefined;
}

export function attributeSimilarity(
  sourceAttributes: Record<string, unknown> = {},
  targetAttributes: Record<string, unknown> = {},
): number {
  const source = new Map<string, string>();
  const target = new Map<string, string>();

  for (const [key, value] of Object.entries(sourceAttributes)) {
    const normalized = normalizeAttributeValue(value);
    if (normalized !== undefined) {
      source.set(key, normalized);
    }
  }
  for (const [key, value] of Object.entries(targetAttributes)) {
    const normalized = normalizeAttributeValue(value);
    if (normalized !== undefined) {
      target.set(key, normalized);
    }
  }

  if (source.size === 0 || target.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const [key, value] of source) {
    if (target.get(key) === value) {
      intersection += 1;
    }
  }

  const union = new Set([...source.keys(), ...target.keys()]).size;
  return union === 0 ? 0 : intersection / union;
}

function candidateListingId(candidate: MatchCandidate): string {
  return candidate.listingId ?? candidate.id ?? candidate.externalId;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function matchProducts(
  source: MatchCandidate,
  target: MatchCandidate,
): ProductMatch | undefined {
  const sourceListingId = candidateListingId(source);
  const targetListingId = candidateListingId(target);

  if (
    source.listingId !== undefined &&
    target.listingId !== undefined &&
    source.listingId === target.listingId
  ) {
    return undefined;
  }

  const sameExternalId =
    source.externalId.trim().length > 0 && source.externalId.trim() === target.externalId.trim();
  const samePlatform =
    source.platform === undefined ||
    target.platform === undefined ||
    source.platform === target.platform;

  if (sameExternalId && samePlatform) {
    return {
      id: newId(),
      sourceListingId,
      targetListingId,
      matchType: 'same_product',
      confidence: 1,
      matchingMethod: 'attribute',
    };
  }

  const textScore = titleJaccard(source.title, target.title);
  const attributeScore = attributeSimilarity(source.attributes, target.attributes);

  if (textScore < TITLE_JACCARD_THRESHOLD && attributeScore < ATTRIBUTE_SIMILARITY_THRESHOLD) {
    return undefined;
  }

  const method = attributeScore >= textScore ? 'attribute' : 'text_similarity';
  const confidence = Math.max(
    textScore >= TITLE_JACCARD_THRESHOLD ? textScore : 0,
    attributeScore >= ATTRIBUTE_SIMILARITY_THRESHOLD ? attributeScore : 0,
  );

  return {
    id: newId(),
    sourceListingId,
    targetListingId,
    matchType: 'similar_product',
    confidence: round(Math.min(1, confidence)),
    matchingMethod: method,
  };
}
