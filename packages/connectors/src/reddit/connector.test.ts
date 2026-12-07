import { describe, expect, it } from 'vitest';

import redditInvalidCreatedUtcFixture from '../../../../tests/fixtures/connectors/reddit-invalid-created-utc.json';
import redditFixture from '../../../../tests/fixtures/connectors/reddit.json';

import { RedditConnector } from './connector.ts';

const FIXED_NOW = '2026-12-07T12:00:00.000Z';

const now = () => new Date(FIXED_NOW);

function fixtureBody(): string {
  return JSON.stringify(redditFixture);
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

function configured(
  fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  return new RedditConnector({
    accessToken: 'test-token',
    now,
    fetch: fetchImpl,
  });
}

describe('RedditConnector', () => {
  it('returns unavailable when credentials are not configured', async () => {
    const connector = new RedditConnector({ now });

    expect(connector.capabilities).toEqual({ searchDiscussions: true });
    expect(connector.rateLimit).toEqual({ requestsPerMinute: 100, burst: 10 });
    expect(connector.source).toBe('reddit');

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ retryable: false });
    expect(result.source.sourceType).toBe('consumer_research');
  });

  it('uses the official search endpoint and OAuth bearer token', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const connector = configured(async (input, init) => {
      const request = { url: requestUrlOf(input) };
      requests.push(init === undefined ? request : { ...request, init });
      return jsonResponse(fixtureBody());
    });

    const result = await connector.searchDiscussions({
      query: 'wall art',
      communities: ['Etsy'],
      limit: 3,
    });

    expect(result.status).toBe('success');
    expect(result.source).toMatchObject({
      connectorId: 'reddit',
      sourceType: 'consumer_research',
      retrievedAt: FIXED_NOW,
    });

    const request = requests[0];
    const requestedUrl = new URL(request?.url ?? '');
    expect(`${requestedUrl.origin}${requestedUrl.pathname}`).toBe(
      'https://oauth.reddit.com/search',
    );
    expect(requestedUrl.searchParams.get('q')).toBe('wall art (subreddit:Etsy)');
    expect(requestedUrl.searchParams.get('limit')).toBe('3');
    expect(requestedUrl.searchParams.get('type')).toBe('link');
    expect(request?.init?.headers).toMatchObject({
      Authorization: 'Bearer test-token',
    });
    expect(result.source.sourceUrl).toBe(request?.url);
    expect(result.source.sourceUrl).not.toMatch(/token|authorization/i);

    expect(result.data?.map((discussion) => discussion.id)).toEqual([
      't3_reddit002',
      't3_reddit004',
      't3_reddit003',
    ]);
    expect(result.metadata?.nextCursor).toBe('t3_reddit004');
  });

  it('forwards the input cursor as the Reddit after parameter', async () => {
    const requestedUrls: string[] = [];
    const connector = configured(async (input) => {
      requestedUrls.push(requestUrlOf(input));
      return jsonResponse(fixtureBody());
    });

    const result = await connector.searchDiscussions({
      query: 'wall art',
      cursor: 't3_previous_page',
    });

    expect(result.status).toBe('success');
    const requestedUrl = new URL(requestedUrls[0] ?? '');
    expect(requestedUrl.searchParams.get('after')).toBe('t3_previous_page');
  });

  it('parses fixture discussions deterministically, deduping and sorting them', async () => {
    const connector = configured(async () => jsonResponse(fixtureBody()));

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('success');
    expect(result.data?.map((discussion) => discussion.id)).toEqual([
      't3_reddit002',
      't3_reddit004',
      't3_reddit003',
      't3_reddit001',
    ]);
    expect(result.data?.[0]).toMatchObject({
      id: 't3_reddit002',
      source: 'reddit',
      title: 'Best wall art for a nursery',
      url: 'https://www.reddit.com/r/Etsy/comments/reddit002/best_wall_art_for_a_nursery/',
      content: 'Looking for botanical prints under $30.',
      author: 'seller_sam',
      community: 'r/Etsy',
      score: 91,
      commentCount: 16,
      createdAt: '2026-01-02T00:00:00.000Z',
      collectedAt: FIXED_NOW,
    });
    expect(result.data?.[3]?.content).toBeUndefined();
  });

  it('filters discussions by requested communities', async () => {
    const connector = configured(async () => jsonResponse(fixtureBody()));

    const result = await connector.searchDiscussions({
      query: 'wall art',
      communities: ['crafts'],
    });

    expect(result.status).toBe('success');
    expect(result.data?.map((discussion) => discussion.id)).toEqual(['t3_reddit001']);
  });

  it('maps HTTP 429 to rate_limited', async () => {
    const connector = configured(async () => jsonResponse('', 429, { 'retry-after': '1' }));

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('rate_limited');
    expect(result.data).toBeUndefined();
    expect(result.error?.message).toContain('1000ms');
  });

  it('maps authentication failures to a non-retryable failed result', async () => {
    const connector = configured(async () => jsonResponse('', 401));

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({
      code: 'CONNECTOR_AUTH_FAILED',
      retryable: false,
    });
  });

  it('returns failed when the listing payload is invalid', async () => {
    const connector = configured(async () => jsonResponse('{"kind":"Listing"}'));

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it('rejects out-of-range created_utc values without throwing', async () => {
    const connector = configured(async () =>
      jsonResponse(JSON.stringify(redditInvalidCreatedUtcFixture)),
    );

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it('rejects absolute permalinks that do not point at Reddit', async () => {
    const connector = configured(async () =>
      jsonResponse(
        JSON.stringify({
          kind: 'Listing',
          data: {
            children: [
              {
                kind: 't3',
                data: {
                  id: 'reddit003',
                  name: 't3_reddit003',
                  title: 'Suspicious permalink',
                  subreddit: 'Etsy',
                  permalink: 'https://evil.example/r/Etsy/comments/reddit003/suspicious/',
                  created_utc: 1767398400,
                },
              },
            ],
          },
        }),
      ),
    );

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('failed');
    expect(result.data).toBeUndefined();
    expect(result.error?.code).toBe('INVALID_RESPONSE');
  });

  it('returns an explicit empty success with a warning when nothing matches', async () => {
    const connector = configured(async () =>
      jsonResponse('{"kind":"Listing","data":{"children":[],"after":null}}'),
    );

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('success');
    expect(result.data).toEqual([]);
    expect(result.metadata?.completeness).toBe(0);
    expect(result.metadata?.warnings?.join(' ')).toMatch(/no discussions/i);
    expect(result.metadata?.nextCursor).toBeUndefined();
  });

  it('rejects empty queries and invalid endpoint configuration', async () => {
    const emptyQuery = await configured(async () => jsonResponse(fixtureBody())).searchDiscussions({
      query: '   ',
    });
    expect(emptyQuery.status).toBe('failed');
    expect(emptyQuery.error?.code).toBe('INVALID_INPUT');

    const badEndpoint = await new RedditConnector({
      accessToken: 'token',
      endpoint: 'not a url',
      now,
      fetch: async () => jsonResponse(fixtureBody()),
    }).searchDiscussions({ query: 'wall art' });
    expect(badEndpoint.status).toBe('failed');
    expect(badEndpoint.error?.code).toBe('INVALID_CONFIGURATION');
  });

  it('maps transport errors to a retryable unavailable result', async () => {
    const connector = configured(async () => {
      throw new Error('connection reset');
    });

    const result = await connector.searchDiscussions({ query: 'wall art' });

    expect(result.status).toBe('unavailable');
    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ retryable: true });
  });
});
