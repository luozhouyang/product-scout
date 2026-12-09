import {
  QuickCollectPayloadSchema,
  parseMarketplaceListing,
  validateQuickCollectConsistency,
  type QuickCollectPayload,
} from '@product-scout/contracts';
import { canonicalizeUrl } from '@product-scout/shared';

import type { QuickTarget } from './target.ts';

export function selectCardRecord(records: unknown[], externalId: string): unknown {
  for (const record of records) {
    if (typeof record !== 'object' || record === null) continue;
    const url = (record as Record<string, unknown>)['url'];
    if (typeof url !== 'string') continue;
    if (parseMarketplaceListing(url)?.externalId === externalId) {
      return record;
    }
  }
  return undefined;
}

export interface BuildPayloadInput {
  quickId: string;
  target: QuickTarget;
  action: 'listing_detail' | 'search';
  targetKind: 'listing' | 'card';
  pageUrl: string;
  records: unknown[];
  extractedAt: string;
  warnings: string[];
  completeness: number;
  title?: string;
}

export function buildQuickCollectPayload(input: BuildPayloadInput): QuickCollectPayload {
  const payload = QuickCollectPayloadSchema.parse({
    quickId: input.quickId,
    platform: input.target.platform,
    action: input.action,
    targetKind: input.targetKind,
    url: input.target.url,
    pageUrl: canonicalizeUrl(input.pageUrl),
    records: input.records,
    extractedAt: input.extractedAt,
    warnings: input.warnings,
    completeness: input.completeness,
    ...(input.title === undefined ? {} : { title: input.title }),
  });

  const consistency = validateQuickCollectConsistency(payload);
  if (!consistency.ok) {
    throw new Error(consistency.message);
  }
  return payload;
}
