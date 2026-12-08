import { describe, expect, it } from 'vitest';

import ali1688Fixture from '../../../../tests/fixtures/connectors/1688.json';
import alibabaFixture from '../../../../tests/fixtures/connectors/alibaba.json';

import { Ali1688SourcingConnector, AlibabaSourcingConnector } from './connector.ts';

const FIXED_NOW = '2026-12-08T12:00:00.000Z';
const ALIBABA_ENDPOINT = 'https://sourcing-fixtures.example.test/alibaba/suppliers';
const ALI1688_ENDPOINT = 'https://sourcing-fixtures.example.test/1688/suppliers';

const now = () => new Date(FIXED_NOW);

function jsonResponse(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function requestUrlOf(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.toString() : input.url;
}

describe('AlibabaSourcingConnector', () => {
  it('returns unavailable without a configured endpoint and never fabricates suppliers', async () => {
    let called = false;
    const connector = new AlibabaSourcingConnector({
      now,
      fetch: async () => {
        called = true;
        return jsonResponse(JSON.stringify(alibabaFixture));
      },
    });

    expect(connector.capabilities).toEqual({ searchSuppliers: true, getSupplierQuote: true });
    expect(connector.source).toBe('alibaba');

    const result = await connector.searchSuppliers({ query: 'ceramic mug' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ retryable: false });
    expect(result.source.sourceType).toBe('sourcing');
    expect(called).toBe(false);
  });

  it('maps a 503 response to unavailable without suppliers', async () => {
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => new Response('', { status: 503 }),
    });

    const result = await connector.searchSuppliers({ query: 'ceramic mug' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error?.retryable).toBe(true);
  });

  it('maps an empty supplier collection to unavailable', async () => {
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => jsonResponse('{"suppliers":[],"quotes":[]}'),
    });

    const result = await connector.searchSuppliers({ query: 'ceramic mug' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
  });

  it('parses the fixture and maps every supplier field', async () => {
    const requestedUrls: string[] = [];
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async (input) => {
        requestedUrls.push(requestUrlOf(input));
        return jsonResponse(JSON.stringify(alibabaFixture));
      },
    });

    const result = await connector.searchSuppliers({
      query: 'ceramic mug',
      market: 'global',
      limit: 10,
    });

    expect(result.status).toBe('success');
    expect(result.metadata?.warnings).toBeUndefined();
    expect(result.source).toMatchObject({
      connectorId: 'alibaba',
      sourceType: 'sourcing',
      retrievedAt: FIXED_NOW,
    });
    expect(result.source.sourceUrl).toBe(requestedUrls[0]);

    const requestedUrl = new URL(requestedUrls[0] ?? '');
    expect(requestedUrl.searchParams.get('q')).toBe('ceramic mug');
    expect(requestedUrl.searchParams.get('market')).toBe('global');
    expect(requestedUrl.searchParams.get('limit')).toBe('10');

    expect(result.data).toHaveLength(2);
    expect(result.data?.[0]).toEqual({
      id: 'alibaba:supplier:1001',
      name: 'Example Ceramics Manufacturing Co., Ltd.',
      platform: 'alibaba',
      url: 'https://example-ceramics.en.alibaba.com/',
      country: 'CN',
      contact: 'sales@example-ceramics.test',
      minimumOrderQuantity: 100,
      leadTimeDays: 25,
      verificationStatus: 'verified',
      verifiedAt: '2026-11-02T08:00:00.000Z',
      metadata: {
        yearsActive: 12,
        tradeAssurance: true,
        platform: 'alibaba',
        retrievedAt: FIXED_NOW,
      },
    });
    expect(result.data?.[1]?.metadata).toEqual({
      platform: 'alibaba',
      retrievedAt: FIXED_NOW,
    });
  });

  it('maps every quote field and filters by supplier and product', async () => {
    const requestedUrls: string[] = [];
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async (input) => {
        requestedUrls.push(requestUrlOf(input));
        return jsonResponse(JSON.stringify(alibabaFixture));
      },
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: 'alibaba:supplier:1001',
      productExternalId: 'alibaba:product:3001',
      quantity: 500,
      currency: 'usd',
    });

    expect(result.status).toBe('success');
    expect(result.data).toEqual([
      {
        id: 'alibaba:quote:2001',
        supplierId: 'alibaba:supplier:1001',
        productId: 'alibaba:product:3001',
        unitPrice: 2.35,
        currency: 'USD',
        minimumOrderQuantity: 100,
        leadTimeDays: 25,
        sourceUrl: 'https://www.alibaba.com/product-detail/example-ceramic-mug_3001.html',
        verifiedAt: '2026-11-02T08:00:00.000Z',
        evidenceId: 'alibaba:evidence:4001',
      },
    ]);

    const requestedUrl = new URL(requestedUrls[0] ?? '');
    expect(requestedUrl.searchParams.get('supplierId')).toBe('alibaba:supplier:1001');
    expect(requestedUrl.searchParams.get('productId')).toBe('alibaba:product:3001');
    expect(requestedUrl.searchParams.get('quantity')).toBe('500');
    expect(requestedUrl.searchParams.get('currency')).toBe('USD');
  });

  it('warns and leaves verifiedAt undefined when the source omits it', async () => {
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => jsonResponse(JSON.stringify(alibabaFixture)),
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: 'alibaba:supplier:1002',
    });

    expect(result.status).toBe('partial');
    expect(result.data?.[0]?.verifiedAt).toBeUndefined();
    expect(result.data?.[0]?.leadTimeDays).toBeUndefined();
    expect(result.data?.[0]?.productId).toBeUndefined();
    const warnings = result.metadata?.warnings?.join(' ') ?? '';
    expect(warnings).toContain('verifiedAt');
    expect(warnings).toContain('leadTimeDays');
    expect(warnings).toContain('productId');
  });

  it('returns unavailable when no quote matches the supplier and product', async () => {
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => jsonResponse(JSON.stringify(alibabaFixture)),
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: 'alibaba:supplier:1001',
      productExternalId: 'alibaba:product:9999',
    });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
  });

  it('returns unsupported for a non-USD quote request without calling the source', async () => {
    let called = false;
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => {
        called = true;
        return jsonResponse(JSON.stringify(alibabaFixture));
      },
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: 'alibaba:supplier:1001',
      currency: 'EUR',
    });

    expect(result.status).toBe('unsupported');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'CONNECTOR_UNSUPPORTED', retryable: false });
    expect(called).toBe(false);
  });

  it('returns unsupported for cursor pagination without calling the source', async () => {
    let called = false;
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => {
        called = true;
        return jsonResponse(JSON.stringify(alibabaFixture));
      },
    });

    const result = await connector.searchSuppliers({ query: 'ceramic mug', cursor: 'page-2' });

    expect(result.status).toBe('unsupported');
    expect(result.data).toBeUndefined();
    expect(called).toBe(false);
  });

  it('returns rate_limited with the retry hint', async () => {
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () => new Response('', { status: 429, headers: { 'retry-after': '2' } }),
    });

    const result = await connector.searchSuppliers({ query: 'ceramic mug' });

    expect(result.status).toBe('rate_limited');
    expect(result.data).toBeUndefined();
    expect(result.error?.message).toContain('2000ms');
  });

  it('fails the response when a supplier record is malformed', async () => {
    const connector = new AlibabaSourcingConnector({
      endpoint: ALIBABA_ENDPOINT,
      now,
      fetch: async () =>
        jsonResponse('{"suppliers":[{"id":"alibaba:supplier:1","name":"No URL"}],"quotes":[]}'),
    });

    const result = await connector.searchSuppliers({ query: 'ceramic mug' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });
});

describe('Ali1688SourcingConnector', () => {
  it('returns unavailable without a configured endpoint', async () => {
    const connector = new Ali1688SourcingConnector({ now });

    expect(connector.capabilities).toEqual({ searchSuppliers: true, getSupplierQuote: true });
    expect(connector.source).toBe('1688');

    const result = await connector.searchSuppliers({ query: '陶瓷马克杯' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.source.sourceType).toBe('sourcing');
  });

  it('maps a 503 response to unavailable', async () => {
    const connector = new Ali1688SourcingConnector({
      endpoint: ALI1688_ENDPOINT,
      now,
      fetch: async () => new Response('', { status: 503 }),
    });

    const result = await connector.searchSuppliers({ query: '陶瓷马克杯' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
  });

  it('parses the fixture and warns about missing optional supplier fields', async () => {
    const connector = new Ali1688SourcingConnector({
      endpoint: ALI1688_ENDPOINT,
      now,
      fetch: async () => jsonResponse(JSON.stringify(ali1688Fixture)),
    });

    const result = await connector.searchSuppliers({ query: '陶瓷马克杯', market: 'CN' });

    expect(result.status).toBe('partial');
    expect(result.data).toHaveLength(2);
    expect(result.data?.[0]).toMatchObject({
      id: '1688:supplier:5001',
      platform: '1688',
      country: 'CN',
      minimumOrderQuantity: 50,
      leadTimeDays: 15,
      verificationStatus: 'verified',
      verifiedAt: '2026-11-20T02:00:00.000Z',
    });
    expect(result.data?.[1]).toMatchObject({
      id: '1688:supplier:5002',
      platform: '1688',
      verificationStatus: 'unverified',
    });
    expect(result.data?.[1]?.verifiedAt).toBeUndefined();
    expect(result.data?.[1]?.country).toBeUndefined();
    expect(result.data?.[1]?.contact).toBeUndefined();
    expect(result.data?.[1]?.leadTimeDays).toBeUndefined();

    const warnings = result.metadata?.warnings?.join(' ') ?? '';
    expect(warnings).toContain('country');
    expect(warnings).toContain('contact');
    expect(warnings).toContain('leadTimeDays');
    expect(warnings).toContain('verifiedAt');
  });

  it('maps a CNY quote and its verifiedAt from the source', async () => {
    const connector = new Ali1688SourcingConnector({
      endpoint: ALI1688_ENDPOINT,
      now,
      fetch: async () => jsonResponse(JSON.stringify(ali1688Fixture)),
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: '1688:supplier:5001',
      currency: 'CNY',
    });

    expect(result.status).toBe('success');
    expect(result.data).toEqual([
      {
        id: '1688:quote:6001',
        supplierId: '1688:supplier:5001',
        productId: '1688:product:7001',
        unitPrice: 4.6,
        currency: 'CNY',
        minimumOrderQuantity: 50,
        leadTimeDays: 15,
        sourceUrl: 'https://detail.1688.com/offer/7001.html',
        verifiedAt: '2026-11-20T02:00:00.000Z',
        evidenceId: '1688:evidence:8001',
      },
    ]);
  });

  it('returns unsupported for a non-CNY quote request', async () => {
    const connector = new Ali1688SourcingConnector({
      endpoint: ALI1688_ENDPOINT,
      now,
      fetch: async () => jsonResponse(JSON.stringify(ali1688Fixture)),
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: '1688:supplier:5001',
      currency: 'USD',
    });

    expect(result.status).toBe('unsupported');
    expect(result.data).toBeUndefined();
  });

  it('returns unavailable when the source has no quote for the supplier', async () => {
    const connector = new Ali1688SourcingConnector({
      endpoint: ALI1688_ENDPOINT,
      now,
      fetch: async () => jsonResponse(JSON.stringify(ali1688Fixture)),
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: '1688:supplier:5002',
    });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
  });

  it('returns unavailable for an empty quote collection', async () => {
    const connector = new Ali1688SourcingConnector({
      endpoint: ALI1688_ENDPOINT,
      now,
      fetch: async () => jsonResponse('{"suppliers":[],"quotes":[]}'),
    });

    const result = await connector.getSupplierQuote({
      supplierExternalId: '1688:supplier:5001',
    });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
  });
});
