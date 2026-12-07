import {
  failed,
  success,
  unavailable,
  type ConnectorRateLimit,
  type ConnectorResult,
  type KeywordTrend,
  type TrendConnector,
  type TrendHistoryInput,
  type TrendSearchInput,
} from '@product-intelligence/connector-sdk';
import type { JsonValue, TrendObservation } from '@product-intelligence/contracts';

import {
  fetchJson,
  invalidResponse,
  mapHttpFailure,
  type FetchJsonFailure,
  type FetchJsonOutcome,
} from '../http.ts';
import {
  compareCodeUnits,
  displayKeyword,
  normalizeKeyword,
  normalizeMarket,
  trendKeywordKey,
} from '../trend-utils.ts';
import type { ConnectorRuntimeOptions, FetchLike, TrendConnectorCapabilities } from '../types.ts';
import {
  asArray,
  asRecord,
  parseDay,
  readNonEmptyString,
  readNonNegativeInteger,
  readTrendIndex,
} from '../validation.ts';

/**
 * Google Trends connector.
 *
 * Data-source terms/availability:
 * - Google publishes no official public Google Trends API. Google's Terms of
 *   Service prohibit automated scraping of the Trends site, and the site
 *   actively challenges non-browser traffic. This connector therefore never
 *   scrapes google.com and never bypasses consent, captcha or anti-bot gates.
 * - Searches are only possible when the caller configures a licensed/authorised
 *   JSON endpoint (for example a paid trends provider that exposes Google
 *   Trends data under contract). Without `endpoint` the connector returns
 *   `unavailable`; it never returns an empty success.
 * - Google Trends values are relative search-interest indices (0-100), not
 *   absolute search volumes. The connector forwards `searchVolume` only when a
 *   configured provider supplies it; it never estimates volumes.
 * - There is no public rate limit to declare for the Google site itself. When a
 *   provider is configured its limit is unknown to this adapter, so callers may
 *   pass `rateLimit`; HTTP 429 is mapped to `rate_limited` using `Retry-After`.
 *
 * Fixture contract: the configured endpoint returns the JSON shape stored in
 * `tests/fixtures/connectors/google-trends.json` — `{ keyword?, market?,
 * timeframe?, points: [{ periodStart, periodEnd, value, searchVolume? }] }`.
 * Points are validated, deduped by `periodStart` (last row wins) and sorted by
 * period start before mapping. History responses are not clamped to `from`/
 * `to`: the configured provider is trusted to honour the requested window.
 * Values outside the documented 0–100 index range are rejected as invalid.
 */

const CONNECTOR_ID = 'google-trends';
const RELATIVE_INDEX_WARNING =
  'Google Trends values are relative search-interest indices (0-100), not absolute search volumes.';

export interface GoogleTrendsConnectorOptions extends ConnectorRuntimeOptions {
  /** Licensed/authorised trends JSON endpoint. Required for any network call. */
  endpoint?: string;
}

interface TrendPoint {
  day: string;
  periodStart: string;
  periodEnd: string;
  value: number;
  searchVolume?: number;
}

function matchesRequestedKeyword(
  payload: Record<string, JsonValue>,
  keyword: string,
  market: string | undefined,
): boolean {
  if (Object.hasOwn(payload, 'keyword')) {
    const rawKeyword = readNonEmptyString(payload, 'keyword');
    if (rawKeyword === undefined || normalizeKeyword(rawKeyword) !== normalizeKeyword(keyword)) {
      return false;
    }
  }

  if (market !== undefined && Object.hasOwn(payload, 'market')) {
    const rawMarket = readNonEmptyString(payload, 'market');
    if (rawMarket === undefined || normalizeMarket(rawMarket) !== market) {
      return false;
    }
  }

  return true;
}

function parsePoints(
  payload: JsonValue,
  keyword: string,
  market: string | undefined,
): TrendPoint[] | undefined {
  const root = asRecord(payload);
  if (root === undefined || !matchesRequestedKeyword(root, keyword, market)) {
    return undefined;
  }

  const rows = asArray(root['points']);
  if (rows === undefined) {
    return undefined;
  }

  const byStartDay = new Map<string, TrendPoint>();

  for (const row of rows) {
    const record = asRecord(row);
    if (record === undefined) {
      return undefined;
    }

    const startText = readNonEmptyString(record, 'periodStart');
    const endText = readNonEmptyString(record, 'periodEnd');
    const value = readTrendIndex(record, 'value');
    if (startText === undefined || endText === undefined || value === undefined) {
      return undefined;
    }

    const start = parseDay(startText);
    const end = parseDay(endText);
    if (start === undefined || end === undefined || start.day > end.day) {
      return undefined;
    }

    const hasVolume = Object.hasOwn(record, 'searchVolume');
    const searchVolume = readNonNegativeInteger(record, 'searchVolume');
    if (hasVolume && searchVolume === undefined) {
      return undefined;
    }

    const point: TrendPoint = {
      day: start.day,
      periodStart: start.start,
      periodEnd: end.end,
      value,
      ...(searchVolume === undefined ? {} : { searchVolume }),
    };

    // Last row for the same period start wins, matching the fixture's duplicate
    // sample and making provider retries idempotent.
    byStartDay.set(start.day, point);
  }

  return [...byStartDay.values()].sort((left, right) => compareCodeUnits(left.day, right.day));
}

function metadataFor(points: readonly TrendPoint[]) {
  const warnings = [RELATIVE_INDEX_WARNING];
  if (points.length === 0) {
    warnings.push('The source returned no trend points for this query.');
  }
  return {
    completeness: points.length === 0 ? 0 : 1,
    warnings,
  };
}

export class GoogleTrendsConnector implements TrendConnector {
  readonly id = CONNECTOR_ID;

  readonly source = CONNECTOR_ID;

  readonly capabilities: TrendConnectorCapabilities = {
    searchKeywords: true,
    getTrendHistory: true,
  };

  readonly rateLimit?: ConnectorRateLimit;

  private readonly endpoint: string | undefined;

  private readonly fetchImpl: FetchLike;

  private readonly now: () => Date;

  private readonly timeoutMs: number;

  constructor(options: GoogleTrendsConnectorOptions = {}) {
    this.endpoint = options.endpoint;
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.now = options.now ?? (() => new Date());
    this.timeoutMs = options.timeoutMs ?? 15_000;
    if (options.rateLimit !== undefined) {
      this.rateLimit = options.rateLimit;
    }
  }

  async searchKeywords(input: TrendSearchInput): Promise<ConnectorResult<KeywordTrend[]>> {
    const keyword = displayKeyword(input.keyword);
    const market = normalizeMarket(input.market);
    const retrievedAt = this.retrievedAt();

    if (normalizeKeyword(keyword) === '') {
      return failed(CONNECTOR_ID, 'A non-empty keyword is required.', {
        sourceType: 'trend',
        retrievedAt,
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    if (this.endpoint === undefined) {
      return unavailable(
        CONNECTOR_ID,
        'Google Trends has no official public API; configure a licensed trends endpoint to enable this connector.',
        { sourceType: 'trend', retrievedAt, retryable: false },
      );
    }

    const requestUrl = this.buildRequestUrl({
      keyword,
      market,
      timeframe: input.timeframe,
    });
    if (requestUrl === undefined) {
      return failed(CONNECTOR_ID, 'The configured Google Trends endpoint is not a valid URL.', {
        sourceType: 'trend',
        retrievedAt,
        code: 'INVALID_CONFIGURATION',
        retryable: false,
      });
    }

    const outcome = await this.request(requestUrl);
    if (outcome.kind !== 'ok') {
      return this.failure(outcome, retrievedAt);
    }

    const points = parsePoints(outcome.value, keyword, market);
    if (points === undefined) {
      return invalidResponse(
        CONNECTOR_ID,
        'trend',
        requestUrl,
        retrievedAt,
        'The Google Trends response did not match the expected point schema.',
      );
    }

    const data = points.map((point) => {
      const trend: KeywordTrend = {
        keyword,
        observedAt: point.periodStart,
        trendIndex: point.value,
        sourceUrl: requestUrl,
      };
      if (market !== undefined) {
        trend.market = market;
      }
      if (point.searchVolume !== undefined) {
        trend.searchVolume = point.searchVolume;
      }
      return trend;
    });

    return success(CONNECTOR_ID, data, {
      sourceType: 'trend',
      sourceUrl: requestUrl,
      retrievedAt,
      metadata: metadataFor(points),
    });
  }

  async getTrendHistory(input: TrendHistoryInput): Promise<ConnectorResult<TrendObservation[]>> {
    const keyword = displayKeyword(input.keyword);
    const market = normalizeMarket(input.market);
    const retrievedAt = this.retrievedAt();

    if (normalizeKeyword(keyword) === '') {
      return failed(CONNECTOR_ID, 'A non-empty keyword is required.', {
        sourceType: 'trend',
        retrievedAt,
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    if (this.endpoint === undefined) {
      return unavailable(
        CONNECTOR_ID,
        'Google Trends has no official public API; configure a licensed trends endpoint to enable this connector.',
        { sourceType: 'trend', retrievedAt, retryable: false },
      );
    }

    const requestUrl = this.buildRequestUrl({
      keyword,
      market,
      from: input.from,
      to: input.to,
    });
    if (requestUrl === undefined) {
      return failed(CONNECTOR_ID, 'The configured Google Trends endpoint is not a valid URL.', {
        sourceType: 'trend',
        retrievedAt,
        code: 'INVALID_CONFIGURATION',
        retryable: false,
      });
    }

    const outcome = await this.request(requestUrl);
    if (outcome.kind !== 'ok') {
      return this.failure(outcome, retrievedAt);
    }

    const points = parsePoints(outcome.value, keyword, market);
    if (points === undefined) {
      return invalidResponse(
        CONNECTOR_ID,
        'trend',
        requestUrl,
        retrievedAt,
        'The Google Trends response did not match the expected point schema.',
      );
    }

    const keywordKey = trendKeywordKey(keyword, market);
    const keywordId = `${CONNECTOR_ID}:${keywordKey}`;
    const data = points.map((point) => ({
      id: `${keywordId}:${point.day}`,
      keywordId,
      periodStart: point.periodStart,
      periodEnd: point.periodEnd,
      value: point.value,
      sourceId: CONNECTOR_ID,
    }));

    return success(CONNECTOR_ID, data, {
      sourceType: 'trend',
      sourceUrl: requestUrl,
      retrievedAt,
      metadata: metadataFor(points),
    });
  }

  private buildRequestUrl(params: Record<string, string | undefined>): string | undefined {
    try {
      const url = new URL(this.endpoint ?? '');
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, value);
        }
      }
      return url.toString();
    } catch {
      return undefined;
    }
  }

  private request(url: string): Promise<FetchJsonOutcome> {
    return fetchJson(
      this.fetchImpl,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'open-product-scout/0.1 (connector: google-trends)',
        },
      },
      this.timeoutMs,
      this.now,
    );
  }

  private failure<T>(outcome: FetchJsonFailure, retrievedAt: string): ConnectorResult<T> {
    return mapHttpFailure<T>(CONNECTOR_ID, 'trend', retrievedAt, outcome);
  }

  private retrievedAt(): string {
    return this.now().toISOString();
  }
}
