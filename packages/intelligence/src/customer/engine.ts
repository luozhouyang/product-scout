/**
 * Evidence-first customer segmentation.
 *
 * Implements §11.2. Every field is derived from an input signal with an
 * evidence reference; when a signal is missing, the field stays empty (or
 * `priceSensitivity` stays `unknown`) instead of being guessed. Age, income and
 * gender are never inferred because the spec forbids inferring demographics
 * from attention/scenario evidence.
 */

import type { ReviewTheme } from './themes.ts';

export interface CountrySignal {
  country: string;
  count: number;
  evidenceIds: string[];
}

export type KeywordSignalKind = 'interest' | 'scenario' | 'motivation' | 'pain_point';

export interface KeywordSignal {
  keyword: string;
  count: number;
  evidenceIds: string[];
  /** Generic keyword signals are treated as interests; other fields need an explicit kind. */
  kind?: KeywordSignalKind;
}

export type PriceSensitivity = 'low' | 'medium' | 'high';

export interface PriceSignal {
  priceSensitivity: PriceSensitivity;
  count: number;
  evidenceIds: string[];
}

export interface CustomerAnalysisInput {
  countrySignals: readonly CountrySignal[];
  reviewThemes: readonly ReviewTheme[];
  keywordSignals: readonly KeywordSignal[];
  /** Convenience union of the evidence used by the caller; signals remain authoritative. */
  evidenceIds: readonly string[];
  priceSignals?: readonly PriceSignal[];
  maxCountries?: number;
  maxItems?: number;
}

/** §11.2 customer segment. Deliberately has no age/income/gender fields. */
export interface CustomerSegment {
  id: string;
  name: string;
  targetCountries: string[];
  interests: string[];
  purchaseScenarios: string[];
  purchaseMotivations: string[];
  painPoints: string[];
  priceSensitivity: PriceSensitivity | 'unknown';
  evidenceIds: string[];
  confidence: number;
}

export type CustomerAnalysisWarningCode =
  | 'country-signals-missing'
  | 'country-signals-without-evidence'
  | 'review-themes-missing'
  | 'review-themes-without-evidence'
  | 'keyword-signals-without-evidence'
  | 'price-signals-without-evidence'
  | 'price-signals-inconclusive'
  | 'no-evidence-backed-segment';

export interface CustomerAnalysisWarning {
  code: CustomerAnalysisWarningCode;
  message: string;
}

export interface CustomerAnalysisResult {
  segments: CustomerSegment[];
  warnings: CustomerAnalysisWarning[];
}

interface RankedLabel {
  label: string;
  count: number;
  evidenceIds: Set<string>;
}

interface UsableCountry {
  country: string;
  count: number;
  evidenceIds: Set<string>;
}

interface UsableTheme extends RankedLabel {
  sentiment: ReviewTheme['sentiment'];
}

interface UsableKeyword extends RankedLabel {
  kind: KeywordSignalKind;
}

interface UsablePrice {
  value: PriceSensitivity;
  count: number;
  evidenceIds: Set<string>;
}

function isPositiveCount(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function normalizeEvidenceIds(ids: readonly string[] | undefined): Set<string> {
  const result = new Set<string>();
  for (const id of ids ?? []) {
    if (typeof id === 'string' && id.trim().length > 0) {
      result.add(id.trim());
    }
  }
  return result;
}

function normalizeCountry(country: string): string {
  const trimmed = country.trim();
  return trimmed.length === 2 ? trimmed.toUpperCase() : trimmed;
}

function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ');
}

function labelKey(label: string): string {
  return label.toLowerCase();
}

function positiveLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

function collectCountries(signals: readonly CountrySignal[]): UsableCountry[] {
  const byCountry = new Map<string, UsableCountry>();
  for (const signal of signals) {
    if (!isPositiveCount(signal.count)) {
      continue;
    }
    const country = normalizeCountry(signal.country ?? '');
    const evidenceIds = normalizeEvidenceIds(signal.evidenceIds);
    if (country.length === 0 || evidenceIds.size === 0) {
      continue;
    }
    const key = labelKey(country);
    const existing = byCountry.get(key);
    if (existing) {
      existing.count += signal.count;
      for (const id of evidenceIds) {
        existing.evidenceIds.add(id);
      }
    } else {
      byCountry.set(key, { country, count: signal.count, evidenceIds });
    }
  }

  return [...byCountry.values()].sort(
    (left, right) => right.count - left.count || (left.country < right.country ? -1 : 1),
  );
}

function collectThemes(themes: readonly ReviewTheme[]): UsableTheme[] {
  const byTheme = new Map<string, UsableTheme>();
  for (const theme of themes) {
    const label = normalizeLabel(theme.theme ?? '');
    const evidenceIds = normalizeEvidenceIds(theme.evidenceIds);
    if (label.length === 0 || !isPositiveCount(theme.count) || evidenceIds.size === 0) {
      continue;
    }
    const key = labelKey(label);
    const existing = byTheme.get(key);
    if (existing) {
      existing.count += theme.count;
      existing.sentiment = existing.sentiment === theme.sentiment ? existing.sentiment : 'mixed';
      for (const id of evidenceIds) {
        existing.evidenceIds.add(id);
      }
    } else {
      byTheme.set(key, {
        label,
        count: theme.count,
        evidenceIds,
        sentiment: theme.sentiment,
      });
    }
  }

  return [...byTheme.values()].sort(
    (left, right) => right.count - left.count || (left.label < right.label ? -1 : 1),
  );
}

function collectKeywords(signals: readonly KeywordSignal[]): UsableKeyword[] {
  const byKeyword = new Map<string, UsableKeyword>();
  for (const signal of signals) {
    const label = normalizeLabel(signal.keyword ?? '');
    const evidenceIds = normalizeEvidenceIds(signal.evidenceIds);
    if (label.length === 0 || !isPositiveCount(signal.count) || evidenceIds.size === 0) {
      continue;
    }
    const kind = signal.kind ?? 'interest';
    const key = `${kind}:${labelKey(label)}`;
    const existing = byKeyword.get(key);
    if (existing) {
      existing.count += signal.count;
      for (const id of evidenceIds) {
        existing.evidenceIds.add(id);
      }
    } else {
      byKeyword.set(key, { label, count: signal.count, evidenceIds, kind });
    }
  }

  return [...byKeyword.values()].sort(
    (left, right) => right.count - left.count || (left.label < right.label ? -1 : 1),
  );
}

function collectPrices(signals: readonly PriceSignal[]): UsablePrice[] {
  const byValue = new Map<PriceSensitivity, UsablePrice>();
  for (const signal of signals) {
    const value = signal.priceSensitivity;
    if (value !== 'low' && value !== 'medium' && value !== 'high') {
      continue;
    }
    if (!isPositiveCount(signal.count)) {
      continue;
    }
    const evidenceIds = normalizeEvidenceIds(signal.evidenceIds);
    if (evidenceIds.size === 0) {
      continue;
    }
    const existing = byValue.get(value);
    if (existing) {
      existing.count += signal.count;
      for (const id of evidenceIds) {
        existing.evidenceIds.add(id);
      }
    } else {
      byValue.set(value, { value, count: signal.count, evidenceIds });
    }
  }
  return [...byValue.values()].sort((left, right) => right.count - left.count);
}

function resolvePriceSensitivity(prices: readonly UsablePrice[]): PriceSensitivity | 'unknown' {
  if (prices.length === 0) {
    return 'unknown';
  }
  const first = prices[0];
  const second = prices[1];
  if (!first) {
    return 'unknown';
  }
  if (second && second.count === first.count) {
    return 'unknown';
  }
  return first.value;
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function ratio(volume: number, target: number): number {
  if (volume <= 0) {
    return 0;
  }
  return Math.min(1, volume / target);
}

function computeConfidence(
  countryVolume: number,
  themeVolume: number,
  keywordVolume: number,
  evidenceCount: number,
  hasPrice: boolean,
): number {
  const confidence =
    0.3 * ratio(countryVolume, 50) +
    0.25 * ratio(themeVolume, 40) +
    0.15 * ratio(keywordVolume, 30) +
    (hasPrice ? 0.1 : 0) +
    0.2 * ratio(evidenceCount, 5);
  return Math.round(Math.min(0.95, confidence) * 100) / 100;
}

function dedupeLabels(labels: readonly RankedLabel[], limit: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const label of labels) {
    const key = labelKey(label.label);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(label.label);
    if (result.length >= limit) {
      break;
    }
  }
  return result;
}

function collectEvidence(labels: readonly RankedLabel[]): string[] {
  const evidence = new Set<string>();
  for (const label of labels) {
    for (const id of label.evidenceIds) {
      evidence.add(id);
    }
  }
  return [...evidence].sort();
}

/**
 * Analyzes customer segments. Returns only evidence-backed segments; an empty
 * list means there is not enough sourced data to describe an audience.
 */
export function analyzeCustomerSegmentsDetailed(
  input: CustomerAnalysisInput,
): CustomerAnalysisResult {
  const warnings: CustomerAnalysisWarning[] = [];

  const countries = collectCountries(input.countrySignals);
  if (input.countrySignals.length === 0) {
    warnings.push({
      code: 'country-signals-missing',
      message: 'No sourced country signals were provided; target countries were not inferred.',
    });
  } else if (countries.length === 0) {
    warnings.push({
      code: 'country-signals-without-evidence',
      message: 'Country signals carried no evidence ids and were ignored.',
    });
  }

  const themes = collectThemes(input.reviewThemes);
  if (input.reviewThemes.length === 0) {
    warnings.push({
      code: 'review-themes-missing',
      message: 'No review themes were provided; interests, pain points and motivations stay empty.',
    });
  } else if (themes.length === 0) {
    warnings.push({
      code: 'review-themes-without-evidence',
      message: 'Review themes carried no evidence ids and were ignored.',
    });
  }

  const keywords = collectKeywords(input.keywordSignals);
  if (input.keywordSignals.length > 0 && keywords.length === 0) {
    warnings.push({
      code: 'keyword-signals-without-evidence',
      message: 'Keyword signals carried no evidence ids and were ignored.',
    });
  }

  const priceSignals = input.priceSignals ?? [];
  const prices = collectPrices(priceSignals);
  if (priceSignals.length > 0 && prices.length === 0) {
    warnings.push({
      code: 'price-signals-without-evidence',
      message: 'Price signals carried no evidence ids and were ignored.',
    });
  }

  const priceSensitivity = resolvePriceSensitivity(prices);
  if (priceSignals.length > 0 && prices.length > 0 && priceSensitivity === 'unknown') {
    warnings.push({
      code: 'price-signals-inconclusive',
      message: 'Price signals disagreed with equal weight; price sensitivity stays unknown.',
    });
  }

  const maxCountries = positiveLimit(input.maxCountries, 10);
  const maxItems = positiveLimit(input.maxItems, 10);

  const positiveThemes = themes.filter((theme) => theme.sentiment === 'positive');
  const negativeThemes = themes.filter((theme) => theme.sentiment === 'negative');
  const interestKeywords = keywords.filter((keyword) => keyword.kind === 'interest');
  const scenarioKeywords = keywords.filter((keyword) => keyword.kind === 'scenario');
  const motivationKeywords = keywords.filter((keyword) => keyword.kind === 'motivation');
  const painKeywords = keywords.filter((keyword) => keyword.kind === 'pain_point');

  const targetCountries = countries.slice(0, maxCountries).map((country) => country.country);
  const interests = dedupeLabels([...positiveThemes, ...interestKeywords], maxItems);
  const purchaseScenarios = dedupeLabels(scenarioKeywords, maxItems);
  const purchaseMotivations = dedupeLabels(motivationKeywords, maxItems);
  const painPoints = dedupeLabels([...negativeThemes, ...painKeywords], maxItems);

  const hasDescriptor =
    targetCountries.length > 0 ||
    interests.length > 0 ||
    purchaseScenarios.length > 0 ||
    purchaseMotivations.length > 0 ||
    painPoints.length > 0 ||
    priceSensitivity !== 'unknown';

  if (!hasDescriptor) {
    warnings.push({
      code: 'no-evidence-backed-segment',
      message: 'No evidence-backed customer signals were available; no segment was created.',
    });
    return { segments: [], warnings };
  }

  const contributingLabels: RankedLabel[] = [
    ...countries.map((country) => ({
      label: country.country,
      count: country.count,
      evidenceIds: country.evidenceIds,
    })),
    ...themes,
    ...keywords,
    ...prices.map((price) => ({
      label: price.value,
      count: price.count,
      evidenceIds: price.evidenceIds,
    })),
  ];
  const evidenceIds = collectEvidence(contributingLabels);
  const name =
    targetCountries.length > 0
      ? `Customers in ${targetCountries.join(', ')}`
      : 'Review-driven customer segment';

  const countryVolume = countries.reduce((total, country) => total + country.count, 0);
  const themeVolume = themes.reduce((total, theme) => total + theme.count, 0);
  const keywordVolume = keywords.reduce((total, keyword) => total + keyword.count, 0);

  const segment: CustomerSegment = {
    id: `customer-segment-${stableHash(`${name}|${evidenceIds.join(',')}`)}`,
    name,
    targetCountries,
    interests,
    purchaseScenarios,
    purchaseMotivations,
    painPoints,
    priceSensitivity,
    evidenceIds,
    confidence: computeConfidence(
      countryVolume,
      themeVolume,
      keywordVolume,
      evidenceIds.length,
      priceSensitivity !== 'unknown',
    ),
  };

  return { segments: [segment], warnings };
}

/**
 * Produces evidence-backed customer segments per §11.2. Demographic fields are
 * intentionally absent: without evidence they are omitted rather than inferred.
 */
export function analyzeCustomerSegments(input: CustomerAnalysisInput): CustomerSegment[] {
  return analyzeCustomerSegmentsDetailed(input).segments;
}
