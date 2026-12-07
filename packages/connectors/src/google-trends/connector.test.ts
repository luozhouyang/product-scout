import { describe, expect, it } from 'vitest';

import googleTrendsFixture from '../../../../tests/fixtures/connectors/google-trends.json';

import { GoogleTrendsConnector } from './connector.ts';

const FIXED_NOW = '2026-12-07T12:00:00.000Z';
const ENDPOINT = 'https://trends.example.test/v1/timeline';

const now = () => new Date(FIXED_NOW);

function fixtureBody(): string {
  return JSON.stringify(googleTrendsFixture);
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

describe('GoogleTrendsConnector', () => {
  it('returns unavailable when the source is not configured', async () => {
    const connector = new GoogleTrendsConnector({ now });

    expect(connector.capabilities).toEqual({
      searchKeywords: true,
      getTrendHistory: true,
    });
    expect(connector.source).toBe('google-trends');

    const result = await connector.searchKeywords({ keyword: 'wall art', market: 'US' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ retryable: false });
    expect(result.source).toMatchObject({
      connectorId: 'google-trends',
      sourceType: 'trend',
      retrievedAt: FIXED_NOW,
    });
  });

  it('returns unavailable instead of empty success when the source fails', async () => {
    const connector = new GoogleTrendsConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => new Response('', { status: 503 }),
    });

    const result = await connector.searchKeywords({ keyword: 'wall art', market: 'US' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ retryable: true });
  });

  it('maps HTTP 429 to rate_limited', async () => {
    const connector = new GoogleTrendsConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => jsonResponse('', 429, { 'retry-after': '2' }),
    });

    const result = await connector.searchKeywords({ keyword: 'wall art', market: 'US' });

    expect(result.status).toBe('rate_limited');
    expect(result.data).toBeUndefined();
    expect(result.error?.message).toContain('2000ms');
  });

  it('parses fixture points deterministically, deduping and sorting them', async () => {
    const requestedUrls: string[] = [];
    const connector = new GoogleTrendsConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async (input) => {
        requestedUrls.push(requestUrlOf(input));
        return jsonResponse(fixtureBody());
      },
    });

    const result = await connector.searchKeywords({
      keyword: 'wall art',
      market: 'us',
      timeframe: 'today 12-m',
    });

    expect(result.status).toBe('success');
    expect(result.source).toMatchObject({
      connectorId: 'google-trends',
      sourceType: 'trend',
      retrievedAt: FIXED_NOW,
    });

    const requestedUrl = new URL(requestedUrls[0] ?? '');
    expect(`${requestedUrl.origin}${requestedUrl.pathname}`).toBe(ENDPOINT);
    expect(requestedUrl.searchParams.get('keyword')).toBe('wall art');
    expect(requestedUrl.searchParams.get('market')).toBe('US');
    expect(requestedUrl.searchParams.get('timeframe')).toBe('today 12-m');
    expect(result.source.sourceUrl).toBe(requestedUrls[0]);

    expect(result.data?.map((point) => point.observedAt)).toEqual([
      '2026-01-04T00:00:00.000Z',
      '2026-01-11T00:00:00.000Z',
      '2026-01-25T00:00:00.000Z',
      '2026-02-01T00:00:00.000Z',
    ]);
    expect(result.data?.map((point) => point.trendIndex)).toEqual([51, 60, 71, 64]);
    expect(result.data?.map((point) => point.searchVolume)).toEqual([
      undefined,
      undefined,
      3100,
      2400,
    ]);
    expect(result.data?.every((point) => point.keyword === 'wall art')).toBe(true);
    expect(result.data?.every((point) => point.market === 'US')).toBe(true);
    expect(result.metadata?.warnings?.join(' ')).toMatch(/relative/i);
  });

  it('returns history observations with stable ids and periods', async () => {
    const connector = new GoogleTrendsConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => jsonResponse(fixtureBody()),
    });

    const result = await connector.getTrendHistory({
      keyword: 'wall art',
      market: 'US',
      from: '2026-01-01',
      to: '2026-02-28',
    });

    expect(result.status).toBe('success');
    expect(result.data?.map((observation) => observation.id)).toEqual([
      'google-trends:us:wall-art:2026-01-04',
      'google-trends:us:wall-art:2026-01-11',
      'google-trends:us:wall-art:2026-01-25',
      'google-trends:us:wall-art:2026-02-01',
    ]);
    expect(result.data?.map((observation) => observation.keywordId)).toEqual([
      'google-trends:us:wall-art',
      'google-trends:us:wall-art',
      'google-trends:us:wall-art',
      'google-trends:us:wall-art',
    ]);
    expect(result.data?.[0]).toMatchObject({
      periodStart: '2026-01-04T00:00:00.000Z',
      periodEnd: '2026-01-10T23:59:59.999Z',
      value: 51,
      sourceId: 'google-trends',
    });
  });

  it('returns failed when the response payload is invalid', async () => {
    const connector = new GoogleTrendsConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () => jsonResponse('{"points":"not-an-array"}'),
    });

    const result = await connector.searchKeywords({ keyword: 'wall art', market: 'US' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it('rejects a payload that belongs to a different keyword', async () => {
    const connector = new GoogleTrendsConnector({
      endpoint: ENDPOINT,
      now,
      fetch: async () =>
        jsonResponse(
          JSON.stringify({
            keyword: 'cat art',
            market: 'US',
            points: [{ periodStart: '2026-01-04', periodEnd: '2026-01-10', value: 10 }],
          }),
        ),
    });

    const result = await connector.searchKeywords({ keyword: 'wall art', market: 'US' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error?.code).toBe('INVALID_RESPONSE');
  });
});
