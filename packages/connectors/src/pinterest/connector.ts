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
  addDaysToDay,
  asArray,
  asRecord,
  parseDay,
  readNonEmptyString,
  readTrendIndex,
} from '../validation.ts';

/**
 * Pinterest Trends connector.
 *
 * Data-source terms/availability:
 * - Pinterest publishes no official public Pinterest Trends API; trends are
 *   shown in the web product. Pinterest's Terms prohibit automated scraping,
 *   and access may require login/region gating that this connector must not
 *   bypass.
 * - Searches are only possible when the caller configures an authorised JSON
 *   endpoint. Without `endpoint` the connector returns `unavailable`; it never
 *   returns an empty success.
 * - Pinterest interest values are relative indices (0-100), not absolute
 *   search volumes. No volume is synthesised.
 * - No public rate limit is declared for the Pinterest site. When a provider is
 *   configured, callers may pass `rateLimit`; HTTP 429 is mapped to
 *   `rate_limited` using `Retry-After`.
 *
 * Fixture contract: the configured endpoint returns the JSON shape stored in
 * `tests/fixtures/connectors/pinterest.json` — `{ keyword?, market?,
 * interestOverTime: [{ week, interest }] }`. Each weekly point is mapped to a
 * Monday-start/7-day period, deduped by week (last row wins) and sorted.
 * History responses are not clamped to `from`/`to`: the configured provider is
 * trusted to honour the requested window. Values outside the documented 0–100
 * index range are rejected as invalid.
 */

const CONNECTOR_ID = 'pinterest';
const RELATIVE_INDEX_WARNING =
  'Pinterest Trends values are relative interest indices (0-100), not absolute search volumes.';

export interface PinterestConnectorOptions extends ConnectorRuntimeOptions {
  /** Authorised Pinterest Trends JSON endpoint. Required for any network call. */
  endpoint?: string;
}

interface TrendPoint {
  day: string;
  periodStart: string;
  periodEnd: string;
  value: number;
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

  const rows = asArray(root['interestOverTime']);
  if (rows === undefined) {
    return undefined;
  }

  const byWeek = new Map<string, TrendPoint>();

  for (const row of rows) {
    const record = asRecord(row);
    if (record === undefined) {
      return undefined;
    }

    const weekText = readNonEmptyString(record, 'week');
    const interest = readTrendIndex(record, 'interest');
    if (weekText === undefined || interest === undefined) {
      return undefined;
    }

    const weekStart = parseDay(weekText);
    const weekEndDay = addDaysToDay(weekText, 6);
    const weekEnd = weekEndDay === undefined ? undefined : parseDay(weekEndDay);
    if (weekStart === undefined || weekEnd === undefined) {
      return undefined;
    }

    const point: TrendPoint = {
      day: weekStart.day,
      periodStart: weekStart.start,
      periodEnd: weekEnd.end,
      value: interest,
    };

    // Last row for the same week wins so provider retries are idempotent.
    byWeek.set(weekStart.day, point);
  }

  return [...byWeek.values()].sort((left, right) => compareCodeUnits(left.day, right.day));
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

export class PinterestConnector implements TrendConnector {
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

  constructor(options: PinterestConnectorOptions = {}) {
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
        'Pinterest Trends has no official public API; configure an authorised trends endpoint to enable this connector.',
        { sourceType: 'trend', retrievedAt, retryable: false },
      );
    }

    const requestUrl = this.buildRequestUrl({
      keyword,
      market,
      timeframe: input.timeframe,
    });
    if (requestUrl === undefined) {
      return failed(CONNECTOR_ID, 'The configured Pinterest Trends endpoint is not a valid URL.', {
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
        'The Pinterest Trends response did not match the expected point schema.',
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
        'Pinterest Trends has no official public API; configure an authorised trends endpoint to enable this connector.',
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
      return failed(CONNECTOR_ID, 'The configured Pinterest Trends endpoint is not a valid URL.', {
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
        'The Pinterest Trends response did not match the expected point schema.',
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
          'User-Agent': 'open-product-scout/0.1 (connector: pinterest)',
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
