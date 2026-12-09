import { describe, expect, it } from 'vitest';

import { ChannelPairedSchema, ChannelReadySchema } from './channel.ts';
import { CollectMessageTypeSchema } from './collect.ts';
import {
  QuickCollectAckPayloadSchema,
  QuickCollectPayloadSchema,
  validateQuickCollectConsistency,
} from './quick.ts';

export const QUICK_ID = 'quick:9f4c1a2b-3d4e-4f50-8a9b-0c1d2e3f4a5b';
export const EXTRACTED_AT = '2026-12-09T00:00:00.000Z';

export function record(overrides: Record<string, unknown> = {}) {
  return {
    platform: 'etsy',
    externalId: '123',
    title: 'Wall art',
    url: 'https://www.etsy.com/listing/123',
    price: { amount: 24, currency: 'USD' },
    images: ['https://i.etsystatic.com/1.jpg'],
    ...overrides,
  };
}

export function payload(overrides: Record<string, unknown> = {}) {
  return {
    quickId: QUICK_ID,
    platform: 'etsy',
    action: 'listing_detail',
    targetKind: 'listing',
    url: 'https://www.etsy.com/listing/123',
    pageUrl: 'https://www.etsy.com/listing/123',
    records: [record()],
    extractedAt: EXTRACTED_AT,
    warnings: [],
    completeness: 0.9,
    ...overrides,
  };
}

describe('QuickCollectPayloadSchema', () => {
  it('accepts a detail payload', () => {
    expect(QuickCollectPayloadSchema.safeParse(payload()).success).toBe(true);
  });

  it('requires exactly one record', () => {
    expect(QuickCollectPayloadSchema.safeParse(payload({ records: [] })).success).toBe(false);
    expect(
      QuickCollectPayloadSchema.safeParse(payload({ records: [record(), record()] })).success,
    ).toBe(false);
  });

  it('rejects a bad quick id and a foreign URL', () => {
    expect(QuickCollectPayloadSchema.safeParse(payload({ quickId: 'task-1' })).success).toBe(false);
    expect(
      QuickCollectPayloadSchema.safeParse(payload({ url: 'https://example.com/listing/1' }))
        .success,
    ).toBe(false);
  });

  it('accepts all supported price shapes and rejects null', () => {
    for (const price of [24, '24.00', { amount: 24, currency: 'USD' }]) {
      expect(
        QuickCollectPayloadSchema.safeParse(payload({ records: [record({ price })] })).success,
      ).toBe(true);
    }
    expect(
      QuickCollectPayloadSchema.safeParse(payload({ records: [record({ price: null })] })).success,
    ).toBe(false);
  });

  it('rejects dangerous attribute keys at any depth', () => {
    const attributes = JSON.parse('{"nested":{"__proto__":{"polluted":true}}}');
    expect(
      QuickCollectPayloadSchema.safeParse(payload({ records: [record({ attributes })] })).success,
    ).toBe(false);
  });
});

describe('validateQuickCollectConsistency', () => {
  it('accepts a matching payload', () => {
    const parsed = QuickCollectPayloadSchema.parse(payload());
    expect(validateQuickCollectConsistency(parsed)).toEqual({ ok: true });
  });

  it.each([
    [{ platform: 'temu' }, 'platform'],
    [{ records: [record({ url: 'https://www.etsy.com/listing/999' })] }, 'record URL'],
    [{ records: [record({ externalId: '999' })] }, 'external id'],
    [{ targetKind: 'card', action: 'listing_detail' }, 'targetKind'],
    [{ records: [record({ platform: 'temu' })] }, 'record platform'],
  ])('rejects %o', (overrides, hint) => {
    const parsed = QuickCollectPayloadSchema.parse(payload(overrides));
    const result = validateQuickCollectConsistency(parsed);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message.toLowerCase()).toContain(hint.toLowerCase());
    }
  });
});

describe('ack and channel features', () => {
  it('parses an ack with a retryable flag', () => {
    expect(
      QuickCollectAckPayloadSchema.parse({
        quickId: QUICK_ID,
        status: 'rejected',
        retryable: true,
        errorCode: 'RATE_LIMITED',
      }),
    ).toMatchObject({ retryable: true });
  });

  it('advertises features on ready and paired frames', () => {
    expect(
      ChannelReadySchema.parse({
        type: 'channel.ready',
        protocolVersion: 1,
        features: ['collect.quick'],
      }).features,
    ).toEqual(['collect.quick']);
    expect(
      ChannelPairedSchema.parse({
        type: 'channel.paired',
        protocolVersion: 1,
        token: 'a'.repeat(64),
        features: ['collect.quick'],
      }).features,
    ).toEqual(['collect.quick']);
  });

  it('registers the new message types', () => {
    expect(CollectMessageTypeSchema.parse('collect.quick')).toBe('collect.quick');
    expect(CollectMessageTypeSchema.parse('collect.quick.ack')).toBe('collect.quick.ack');
  });
});
