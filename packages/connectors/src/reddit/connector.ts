import {
  failed,
  success,
  unavailable,
  type ConnectorMetadata,
  type ConnectorRateLimit,
  type ConnectorResult,
  type ConsumerResearchCapabilities,
  type ConsumerResearchConnector,
  type Discussion,
  type DiscussionSearchInput,
} from '@product-intelligence/connector-sdk';
import type { JsonValue } from '@product-intelligence/contracts';

import {
  fetchJson,
  invalidResponse,
  mapHttpFailure,
  type FetchJsonFailure,
  type FetchJsonOutcome,
} from '../http.ts';
import { compareCodeUnits } from '../trend-utils.ts';
import type { ConnectorRuntimeOptions, FetchLike } from '../types.ts';
import {
  asArray,
  asRecord,
  readFiniteNumber,
  readNonEmptyString,
  readNonNegativeInteger,
  readString,
} from '../validation.ts';

/**
 * Reddit consumer-research connector.
 *
 * Data-source terms/availability:
 * - Reddit exposes an official OAuth2 Data API. This connector only calls that
 *   API (`https://oauth.reddit.com`); it never scrapes reddit.com, bypasses
 *   login, or evades rate limits.
 * - A caller-supplied OAuth access token is required. Without one the
 *   connector returns `unavailable`; it never invents discussions or returns an
 *   empty success.
 * - Documented API rate limit: 100 queries per minute per OAuth client on the
 *   free tier. A descriptive `User-Agent` is required by Reddit's API rules.
 *   The declared `burst` is a conservative local scheduling hint, not a
 *   Reddit-published figure. HTTP 429 is mapped to `rate_limited` using
 *   `Retry-After`.
 * - Non-post rows (comments), `[deleted]`/`[removed]` posts and duplicate ids
 *   are skipped/deduped deterministically.
 * - `sourceUrl` is the request URL only; the bearer token never enters evidence.
 *
 * Fixture contract: the endpoint returns a Reddit `Listing` as stored in
 * `tests/fixtures/connectors/reddit.json`. Discussions are deduped by id (last
 * row wins), sorted by score, recency and id, then limited.
 */

const CONNECTOR_ID = 'reddit';
const DEFAULT_ENDPOINT = 'https://oauth.reddit.com/search';
const DEFAULT_USER_AGENT = 'open-product-scout/0.1 (connector: reddit)';
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const REDDIT_ORIGIN = 'https://www.reddit.com';

/**
 * Reddit documents 100 QPM per OAuth client on the free tier. `burst` is a
 * conservative local scheduling hint, not a Reddit-published limit.
 */
const DEFAULT_RATE_LIMIT: ConnectorRateLimit = {
  requestsPerMinute: 100,
  burst: 10,
};

export interface RedditConnectorOptions extends ConnectorRuntimeOptions {
  /** OAuth2 bearer token issued by Reddit. Required for any network call. */
  accessToken?: string;
  /** Override the official OAuth search endpoint (tests/staging only). */
  endpoint?: string;
  /** Reddit requires a descriptive User-Agent. */
  userAgent?: string;
}

type ParsedChild =
  | { kind: 'discussion'; discussion: Discussion }
  | { kind: 'skip' }
  | { kind: 'invalid' };

function normalizeLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)));
}

function normalizeCommunity(value: string): string | undefined {
  const trimmed = value.trim().replace(/^\/?r\//i, '');
  return trimmed === '' ? undefined : trimmed;
}

function bareCommunityName(community: string): string {
  return community
    .trim()
    .replace(/^\/?r\//i, '')
    .toLowerCase();
}

function compareDiscussions(left: Discussion, right: Discussion): number {
  const scoreDelta = (right.score ?? 0) - (left.score ?? 0);
  if (scoreDelta !== 0) {
    return scoreDelta;
  }

  const createdAtDelta = compareCodeUnits(right.createdAt ?? '', left.createdAt ?? '');
  if (createdAtDelta !== 0) {
    return createdAtDelta;
  }

  return compareCodeUnits(left.id, right.id);
}

/** Only accept evidence URLs that actually point at Reddit. */
function isRedditHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'redd.it' || host === 'reddit.com' || host.endsWith('.reddit.com');
}

function parseChild(child: JsonValue, collectedAt: string): ParsedChild {
  const childRecord = asRecord(child);
  if (childRecord === undefined) {
    return { kind: 'invalid' };
  }

  // Link listings only; comment rows are valid but irrelevant here.
  if (readString(childRecord, 'kind') !== 't3') {
    return { kind: 'skip' };
  }

  const data = asRecord(childRecord['data']);
  if (data === undefined) {
    return { kind: 'invalid' };
  }

  const idText = readNonEmptyString(data, 'id');
  const name = readNonEmptyString(data, 'name');
  const id = name ?? (idText === undefined ? undefined : `t3_${idText}`);
  const title = readNonEmptyString(data, 'title');
  const permalink = readNonEmptyString(data, 'permalink');

  if (id === undefined || title === undefined || permalink === undefined) {
    return { kind: 'invalid' };
  }

  if (title === '[deleted]' || title === '[removed]') {
    return { kind: 'skip' };
  }

  let url: string;
  try {
    const parsedUrl = new URL(permalink, REDDIT_ORIGIN);
    if (
      (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
      !isRedditHost(parsedUrl.hostname)
    ) {
      return { kind: 'invalid' };
    }
    url = parsedUrl.toString();
  } catch {
    return { kind: 'invalid' };
  }

  const subreddit = readNonEmptyString(data, 'subreddit');
  const author = readNonEmptyString(data, 'author');
  const selftext = readNonEmptyString(data, 'selftext');
  const score = readFiniteNumber(data, 'score');
  const commentCount = readNonNegativeInteger(data, 'num_comments');

  if (Object.hasOwn(data, 'num_comments') && commentCount === undefined) {
    return { kind: 'invalid' };
  }

  let createdAt: string | undefined;
  if (Object.hasOwn(data, 'created_utc')) {
    const createdUtc = readFiniteNumber(data, 'created_utc');
    if (createdUtc === undefined || createdUtc < 0) {
      return { kind: 'invalid' };
    }
    const createdDate = new Date(createdUtc * 1000);
    if (Number.isNaN(createdDate.getTime())) {
      // Out-of-range epoch seconds (e.g. 1e300) must be an invalid payload,
      // never an unhandled RangeError from toISOString().
      return { kind: 'invalid' };
    }
    createdAt = createdDate.toISOString();
  }

  const discussion: Discussion = {
    id,
    source: CONNECTOR_ID,
    title,
    url,
    collectedAt,
    ...(selftext === undefined ? {} : { content: selftext }),
    ...(author === undefined ? {} : { author }),
    ...(subreddit === undefined ? {} : { community: `r/${subreddit}` }),
    ...(score === undefined ? {} : { score }),
    ...(commentCount === undefined ? {} : { commentCount }),
    ...(createdAt === undefined ? {} : { createdAt }),
  };

  return { kind: 'discussion', discussion };
}

interface ParsedListing {
  discussions: Discussion[];
  nextCursor?: string;
}

function parseListing(payload: JsonValue, collectedAt: string): ParsedListing | undefined {
  const root = asRecord(payload);
  if (root === undefined) {
    return undefined;
  }

  const kind = readString(root, 'kind');
  if (kind !== undefined && kind !== 'Listing') {
    return undefined;
  }

  const data = asRecord(root['data']);
  if (data === undefined) {
    return undefined;
  }

  const children = asArray(data['children']);
  if (children === undefined) {
    return undefined;
  }

  const byId = new Map<string, Discussion>();
  for (const child of children) {
    const parsed = parseChild(child, collectedAt);
    if (parsed.kind === 'invalid') {
      return undefined;
    }
    if (parsed.kind === 'discussion') {
      // Last row wins so duplicated API rows are idempotent.
      byId.set(parsed.discussion.id, parsed.discussion);
    }
  }

  const nextCursor = readNonEmptyString(data, 'after');
  return {
    discussions: [...byId.values()],
    ...(nextCursor === undefined ? {} : { nextCursor }),
  };
}

export class RedditConnector implements ConsumerResearchConnector {
  readonly id = CONNECTOR_ID;

  readonly source = CONNECTOR_ID;

  readonly capabilities: ConsumerResearchCapabilities = {
    searchDiscussions: true,
  };

  readonly rateLimit: ConnectorRateLimit;

  private readonly accessToken: string | undefined;

  private readonly endpoint: string;

  private readonly userAgent: string;

  private readonly fetchImpl: FetchLike;

  private readonly now: () => Date;

  private readonly timeoutMs: number;

  constructor(options: RedditConnectorOptions = {}) {
    this.accessToken = options.accessToken?.trim();
    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.now = options.now ?? (() => new Date());
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.rateLimit = options.rateLimit ?? DEFAULT_RATE_LIMIT;
  }

  async searchDiscussions(input: DiscussionSearchInput): Promise<ConnectorResult<Discussion[]>> {
    const query = input.query.trim();
    const retrievedAt = this.retrievedAt();

    if (query === '') {
      return failed(CONNECTOR_ID, 'A non-empty search query is required.', {
        sourceType: 'consumer_research',
        retrievedAt,
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    if (this.accessToken === undefined || this.accessToken === '') {
      return unavailable(
        CONNECTOR_ID,
        'Reddit requires an OAuth2 access token; configure Reddit credentials to enable this connector.',
        { sourceType: 'consumer_research', retrievedAt, retryable: false },
      );
    }

    const communities = [
      ...new Set(
        (input.communities ?? [])
          .map(normalizeCommunity)
          .filter((value): value is string => value !== undefined),
      ),
    ];
    const searchQuery =
      communities.length === 0
        ? query
        : `${query} (${communities.map((community) => `subreddit:${community}`).join(' OR ')})`;
    const limit = normalizeLimit(input.limit);

    let url: URL;
    try {
      url = new URL(this.endpoint);
    } catch {
      return failed(CONNECTOR_ID, 'The configured Reddit endpoint is not a valid URL.', {
        sourceType: 'consumer_research',
        retrievedAt,
        code: 'INVALID_CONFIGURATION',
        retryable: false,
      });
    }

    url.searchParams.set('q', searchQuery);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('sort', 'relevance');
    url.searchParams.set('type', 'link');
    url.searchParams.set('raw_json', '1');
    const cursor = input.cursor?.trim();
    if (cursor !== undefined && cursor !== '') {
      url.searchParams.set('after', cursor);
    }
    const requestUrl = url.toString();

    const outcome = await this.request(requestUrl, this.accessToken);
    if (outcome.kind !== 'ok') {
      return this.failure(outcome, retrievedAt);
    }

    const listing = parseListing(outcome.value, retrievedAt);
    if (listing === undefined) {
      return invalidResponse(
        CONNECTOR_ID,
        'consumer_research',
        requestUrl,
        retrievedAt,
        'The Reddit response did not match the expected Listing schema.',
      );
    }

    const communityFilter = new Set(communities.map((community) => community.toLowerCase()));
    const filtered =
      communities.length === 0
        ? listing.discussions
        : listing.discussions.filter(
            (discussion) =>
              discussion.community !== undefined &&
              communityFilter.has(bareCommunityName(discussion.community)),
          );

    const data = filtered.sort(compareDiscussions).slice(0, limit);
    const metadata: ConnectorMetadata = {
      completeness: data.length === 0 ? 0 : 1,
      ...(data.length === 0
        ? { warnings: ['The source returned no discussions for this query.'] }
        : {}),
    };
    if (listing.nextCursor !== undefined) {
      metadata.nextCursor = listing.nextCursor;
    }

    return success(CONNECTOR_ID, data, {
      sourceType: 'consumer_research',
      sourceUrl: requestUrl,
      retrievedAt,
      metadata,
    });
  }

  private request(url: string, token: string): Promise<FetchJsonOutcome> {
    return fetchJson(
      this.fetchImpl,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': this.userAgent,
        },
      },
      this.timeoutMs,
      this.now,
    );
  }

  private failure<T>(outcome: FetchJsonFailure, retrievedAt: string): ConnectorResult<T> {
    return mapHttpFailure<T>(CONNECTOR_ID, 'consumer_research', retrievedAt, outcome);
  }

  private retrievedAt(): string {
    return this.now().toISOString();
  }
}
