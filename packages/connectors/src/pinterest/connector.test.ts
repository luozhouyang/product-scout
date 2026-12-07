import { describe, expect, it } from 'vitest';

import pinterestFixture from '../../../../tests/fixtures/connectors/pinterest.json';

import { PinterestConnector } from './connector.ts';

const FIXED_NOW = '2026-12-07T12:00:00.000Z';
const ENDPOINT = 'https://pinterest-trends.example.test/v1/interest';

const now = () => new Date(FIXED_NOW);

function fixtureBody(): string {
  return JSON.stringify(pinterestFixture);
}

function requestUrlOf(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.toString() : input.url;
}

function jsonResponse(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('PinterestConnector', () => {
  it('returns unavailable when the source is not configured', async () => {
    const connector = new PinterestConnector({ now });

    expect(connector.capabilities).toEqual({
      searchKeywords: true,
      getTrendHistory: true,
    });
    expect(connector.source).toBe('pinterest');

    const result = await connector.searchKeywords({ keyword: 'boho wall art', market: 'US' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ retryable: false });
    expect(result.source.sourceType).toBe('trend');
  });

  it('returns rate_limited when the source rate limits', async () => {
    const connector = new PinterestConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => jsonResponse('', 429, { 'retry-after': '3' }),
    });

    const result = await connector.searchKeywords({ keyword: 'boho wall art', market: 'US' });

    expect(result.status).toBe('rate_limited');
    expect(result.data).toBeUndefined();
    expect(result.error?.message).toContain('3000ms');
  });

  it('parses weekly interest deterministically, deduping and sorting it', async () => {
    const requestedUrls: string[] = [];
    const connector = new PinterestConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async (input) => {
        requestedUrls.push(requestUrlOf(input));
        return jsonResponse(fixtureBody());
      },
    });

    const result = await connector.searchKeywords({ keyword: 'Boho Wall Art', market: 'us' });

    expect(result.status).toBe('success');
    expect(result.source).toMatchObject({
      connectorId: 'pinterest',
      sourceType: 'trend',
      retrievedAt: FIXED_NOW,
    });
    expect(result.source.sourceUrl).toBe(requestedUrls[0]);

    const requestedUrl = new URL(requestedUrls[0] ?? '');
    expect(`${requestedUrl.origin}${requestedUrl.pathname}`).toBe(ENDPOINT);
    expect(requestedUrl.searchParams.get('keyword')).toBe('Boho Wall Art');
    expect(requestedUrl.searchParams.get('market')).toBe('US');

    expect(result.data?.map((point) => point.observedAt)).toEqual([
      '2025-12-29T00:00:00.000Z',
      '2026-01-05T00:00:00.000Z',
      '2026-01-12T00:00:00.000Z',
      '2026-01-19T00:00:00.000Z',
    ]);
    expect(result.data?.map((point) => point.trendIndex)).toEqual([14, 23, 27, 31]);
    expect(result.data?.every((point) => point.searchVolume === undefined)).toBe(true);
    expect(result.data?.every((point) => point.market === 'US')).toBe(true);
    expect(result.metadata?.warnings?.join(' ')).toMatch(/relative/i);
  });

  it('derives end-of-week periods for history observations', async () => {
    const connector = new PinterestConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => jsonResponse(fixtureBody()),
    });

    const result = await connector.getTrendHistory({
      keyword: 'boho wall art',
      market: 'US',
      from: '2025-12-01',
      to: '2026-02-01',
    });

    expect(result.status).toBe('success');
    expect(result.data?.map((observation) => observation.id)).toEqual([
      'pinterest:us:boho-wall-art:2025-12-29',
      'pinterest:us:boho-wall-art:2026-01-05',
      'pinterest:us:boho-wall-art:2026-01-12',
      'pinterest:us:boho-wall-art:2026-01-19',
    ]);
    expect(result.data?.[0]).toMatchObject({
      periodStart: '2025-12-29T00:00:00.000Z',
      periodEnd: '2026-01-04T23:59:59.999Z',
      value: 14,
      keywordId: 'pinterest:us:boho-wall-art',
      sourceId: 'pinterest',
    });
  });

  it('returns failed when the response payload is invalid', async () => {
    const connector = new PinterestConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => jsonResponse('{"interestOverTime":[{"week":"nope"}]}'),
    });

    const result = await connector.searchKeywords({ keyword: 'boho wall art', market: 'US' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });
});
