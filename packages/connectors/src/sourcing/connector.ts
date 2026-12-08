import {
  failed,
  partial,
  success,
  unavailable,
  unsupported,
  type ConnectorMetadata,
  type ConnectorRateLimit,
  type ConnectorResult,
  type SourcingConnector,
  type SupplierQuoteInput,
  type SupplierSearchInput,
} from '@product-intelligence/connector-sdk';
import type { JsonValue, Supplier, SupplierQuote } from '@product-intelligence/contracts';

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
  readNonEmptyString,
  readNonNegativeInteger,
  readNonNegativeNumber,
  readString,
} from '../validation.ts';
import {
  ALI1688_SOURCING_CAPABILITIES,
  ALIBABA_SOURCING_CAPABILITIES,
  type SourcingConnectorCapabilities,
} from './capabilities.ts';

/**
 * Alibaba / 1688 sourcing connectors.
 *
 * Data-source terms/availability:
 * - Neither connector scrapes the marketplace, bypasses login, captcha or
 *   platform limits, negotiates prices, or places orders. They only read a
 *   caller-supplied, authorised JSON endpoint.
 * - Without `endpoint` both return `unavailable`; they never invent supplier
 *   names, prices, MOQs or verification timestamps.
 * - Every supplier carries its marketplace URL and the retrieval time
 *   (`metadata.retrievedAt`). Every quote carries its source URL; `verifiedAt`
 *   is copied from the source when present and is never synthesised. A quote
 *   without `verifiedAt` stays `undefined` and adds a warning.
 * - Optional fields that the source omits stay `undefined` and add a warning
 *   rather than being defaulted.
 * - Pagination is not part of the fixture contract, so a non-empty search
 *   cursor returns `unsupported`. Quotes are reported in a single currency per
 *   platform (Alibaba: USD, 1688: CNY); asking for another currency returns
 *   `unsupported` instead of converting with an invented FX rate.
 *
 * Fixture contract: the configured endpoint returns the JSON stored in
 * `tests/fixtures/connectors/alibaba.json` / `1688.json` as
 * `{ suppliers: [...], quotes: [...] }`. Records are validated strictly; a
 * malformed record fails the response (`INVALID_RESPONSE`) rather than
 * silently dropping rows. An empty collection is `unavailable`, never an empty
 * success.
 */

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const CURRENCY_PATTERN = /^[A-Za-z]{3}$/;
const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const VERIFICATION_STATUSES = new Set(['unverified', 'verified', 'stale']);

export interface SourcingConnectorRuntimeOptions extends ConnectorRuntimeOptions {
  /** Authorised sourcing JSON endpoint. Required for any network call. */
  endpoint?: string;
}

interface ParseContext {
  platform: string;
  quoteCurrency: string;
  retrievedAt: string;
  isSourceUrl: (url: string) => boolean;
}

type OptionalField<T> = { ok: true; value: T | undefined } | { ok: false };

interface ParsedSupplier {
  supplier: Supplier;
  warnings: string[];
}

interface ParsedQuote {
  quote: SupplierQuote;
  warnings: string[];
}

function normalizeLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)));
}

function isIsoTimestamp(value: string): boolean {
  return ISO_TIMESTAMP_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}

function readPositiveInteger(record: Record<string, JsonValue>, key: string): number | undefined {
  const value = readNonNegativeInteger(record, key);
  return value !== undefined && value > 0 ? value : undefined;
}

function readVerificationStatus(
  record: Record<string, JsonValue>,
): Supplier['verificationStatus'] | undefined {
  const value = readString(record, 'verificationStatus');
  if (value === undefined || !VERIFICATION_STATUSES.has(value)) {
    return undefined;
  }
  return value as Supplier['verificationStatus'];
}

function readOptionalStringField(
  record: Record<string, JsonValue>,
  key: string,
): OptionalField<string> {
  if (!Object.hasOwn(record, key)) {
    return { ok: true, value: undefined };
  }
  const value = readNonEmptyString(record, key);
  return value === undefined ? { ok: false } : { ok: true, value };
}

function readOptionalIntegerField(
  record: Record<string, JsonValue>,
  key: string,
): OptionalField<number> {
  if (!Object.hasOwn(record, key)) {
    return { ok: true, value: undefined };
  }
  const value = readNonNegativeInteger(record, key);
  return value === undefined ? { ok: false } : { ok: true, value };
}

function readOptionalTimestampField(
  record: Record<string, JsonValue>,
  key: string,
): OptionalField<string> {
  if (!Object.hasOwn(record, key)) {
    return { ok: true, value: undefined };
  }
  const value = readNonEmptyString(record, key);
  return value === undefined || !isIsoTimestamp(value) ? { ok: false } : { ok: true, value };
}

function missingFieldWarning(kind: string, id: string, field: string): string {
  return `${kind} "${id}" is missing ${field}; it stays undefined.`;
}

function parseSupplier(value: JsonValue, context: ParseContext): ParsedSupplier | undefined {
  const record = asRecord(value);
  if (record === undefined) {
    return undefined;
  }

  const id = readNonEmptyString(record, 'id');
  const name = readNonEmptyString(record, 'name');
  const url = readNonEmptyString(record, 'url');
  const verificationStatus = readVerificationStatus(record);
  if (
    id === undefined ||
    name === undefined ||
    url === undefined ||
    verificationStatus === undefined ||
    !context.isSourceUrl(url)
  ) {
    return undefined;
  }

  const country = readOptionalStringField(record, 'country');
  const contact = readOptionalStringField(record, 'contact');
  const minimumOrderQuantity = readOptionalIntegerField(record, 'minimumOrderQuantity');
  const leadTimeDays = readOptionalIntegerField(record, 'leadTimeDays');
  const verifiedAt = readOptionalTimestampField(record, 'verifiedAt');
  if (
    !country.ok ||
    !contact.ok ||
    !minimumOrderQuantity.ok ||
    !leadTimeDays.ok ||
    !verifiedAt.ok
  ) {
    return undefined;
  }

  const sourceMetadata = asRecord(record['metadata']);
  if (Object.hasOwn(record, 'metadata') && sourceMetadata === undefined) {
    return undefined;
  }

  const warnings: string[] = [];
  if (country.value === undefined) {
    warnings.push(missingFieldWarning('Supplier', id, 'country'));
  }
  if (contact.value === undefined) {
    warnings.push(missingFieldWarning('Supplier', id, 'contact'));
  }
  if (minimumOrderQuantity.value === undefined) {
    warnings.push(missingFieldWarning('Supplier', id, 'minimumOrderQuantity'));
  }
  if (leadTimeDays.value === undefined) {
    warnings.push(missingFieldWarning('Supplier', id, 'leadTimeDays'));
  }
  if (verifiedAt.value === undefined) {
    warnings.push(missingFieldWarning('Supplier', id, 'verifiedAt'));
  }

  const supplier: Supplier = {
    id,
    name,
    platform: context.platform,
    url,
    verificationStatus,
    metadata: {
      ...(sourceMetadata ?? {}),
      platform: context.platform,
      retrievedAt: context.retrievedAt,
    },
    ...(country.value === undefined ? {} : { country: country.value }),
    ...(contact.value === undefined ? {} : { contact: contact.value }),
    ...(minimumOrderQuantity.value === undefined
      ? {}
      : { minimumOrderQuantity: minimumOrderQuantity.value }),
    ...(leadTimeDays.value === undefined ? {} : { leadTimeDays: leadTimeDays.value }),
    ...(verifiedAt.value === undefined ? {} : { verifiedAt: verifiedAt.value }),
  };

  return { supplier, warnings };
}

function parseQuote(value: JsonValue, context: ParseContext): ParsedQuote | undefined {
  const record = asRecord(value);
  if (record === undefined) {
    return undefined;
  }

  const id = readNonEmptyString(record, 'id');
  const supplierId = readNonEmptyString(record, 'supplierId');
  const unitPrice = readNonNegativeNumber(record, 'unitPrice');
  const currencyText = readNonEmptyString(record, 'currency');
  const minimumOrderQuantity = readPositiveInteger(record, 'minimumOrderQuantity');
  const sourceUrl = readNonEmptyString(record, 'sourceUrl');
  if (
    id === undefined ||
    supplierId === undefined ||
    unitPrice === undefined ||
    currencyText === undefined ||
    minimumOrderQuantity === undefined ||
    sourceUrl === undefined ||
    !context.isSourceUrl(sourceUrl)
  ) {
    return undefined;
  }

  const currency = currencyText.toUpperCase();
  if (!CURRENCY_PATTERN.test(currency) || currency !== context.quoteCurrency) {
    return undefined;
  }

  const productId = readOptionalStringField(record, 'productId');
  const leadTimeDays = readOptionalIntegerField(record, 'leadTimeDays');
  const verifiedAt = readOptionalTimestampField(record, 'verifiedAt');
  const evidenceId = readOptionalStringField(record, 'evidenceId');
  if (!productId.ok || !leadTimeDays.ok || !verifiedAt.ok || !evidenceId.ok) {
    return undefined;
  }

  const warnings: string[] = [];
  if (productId.value === undefined) {
    warnings.push(missingFieldWarning('Quote', id, 'productId'));
  }
  if (leadTimeDays.value === undefined) {
    warnings.push(missingFieldWarning('Quote', id, 'leadTimeDays'));
  }
  if (verifiedAt.value === undefined) {
    warnings.push(missingFieldWarning('Quote', id, 'verifiedAt'));
  }
  if (evidenceId.value === undefined) {
    warnings.push(missingFieldWarning('Quote', id, 'evidenceId'));
  }

  const quote: SupplierQuote = {
    id,
    supplierId,
    unitPrice,
    currency,
    minimumOrderQuantity,
    sourceUrl,
    ...(productId.value === undefined ? {} : { productId: productId.value }),
    ...(leadTimeDays.value === undefined ? {} : { leadTimeDays: leadTimeDays.value }),
    ...(verifiedAt.value === undefined ? {} : { verifiedAt: verifiedAt.value }),
    ...(evidenceId.value === undefined ? {} : { evidenceId: evidenceId.value }),
  };

  return { quote, warnings };
}

function compareSuppliers(left: Supplier, right: Supplier): number {
  return compareCodeUnits(left.id, right.id);
}

function compareQuotes(left: SupplierQuote, right: SupplierQuote): number {
  const priceDelta = left.unitPrice - right.unitPrice;
  if (priceDelta !== 0) {
    return priceDelta;
  }
  const moqDelta = left.minimumOrderQuantity - right.minimumOrderQuantity;
  if (moqDelta !== 0) {
    return moqDelta;
  }
  return compareCodeUnits(left.id, right.id);
}

function metadataFor(warnings: readonly string[]): ConnectorMetadata | undefined {
  if (warnings.length === 0) {
    return undefined;
  }
  return { completeness: 1, warnings: [...warnings] };
}

function isHostedOn(url: string, hosts: readonly string[]): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return hosts.some((base) => host === base || host.endsWith(`.${base}`));
  } catch {
    return false;
  }
}

abstract class AuthorisedSourcingConnector implements SourcingConnector {
  abstract readonly id: string;

  abstract readonly source: string;

  abstract readonly capabilities: SourcingConnectorCapabilities;

  protected abstract readonly platform: string;

  /** Currency the configured quote feed reports for this platform. */
  protected abstract readonly quoteCurrency: string;

  /** Marketplace domains a supplier/quote source URL must belong to. */
  protected abstract readonly sourceHosts: readonly string[];

  readonly rateLimit?: ConnectorRateLimit;

  private readonly endpoint: string | undefined;

  private readonly fetchImpl: FetchLike;

  private readonly now: () => Date;

  private readonly timeoutMs: number;

  protected constructor(options: SourcingConnectorRuntimeOptions = {}) {
    this.endpoint = options.endpoint;
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.now = options.now ?? (() => new Date());
    this.timeoutMs = options.timeoutMs ?? 15_000;
    if (options.rateLimit !== undefined) {
      this.rateLimit = options.rateLimit;
    }
  }

  async searchSuppliers(input: SupplierSearchInput): Promise<ConnectorResult<Supplier[]>> {
    const query = input.query.trim();
    const retrievedAt = this.retrievedAt();

    if (query === '') {
      return failed(this.id, 'A non-empty search query is required.', {
        sourceType: 'sourcing',
        retrievedAt,
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    const cursor = input.cursor?.trim();
    if (cursor !== undefined && cursor !== '') {
      return unsupported(this.id, 'supplier search pagination (cursor)', {
        sourceType: 'sourcing',
        retrievedAt,
      });
    }

    if (this.endpoint === undefined) {
      return this.notConfigured(retrievedAt);
    }

    const limit = normalizeLimit(input.limit);
    const requestUrl = this.buildRequestUrl({
      q: query,
      market: input.market,
      limit: input.limit === undefined ? undefined : String(limit),
    });
    if (requestUrl === undefined) {
      return this.invalidEndpoint(retrievedAt);
    }

    const outcome = await this.request(requestUrl);
    if (outcome.kind !== 'ok') {
      return this.failure(outcome, retrievedAt);
    }

    const root = asRecord(outcome.value);
    const records = root === undefined ? undefined : asArray(root['suppliers']);
    if (records === undefined) {
      return invalidResponse(
        this.id,
        'sourcing',
        requestUrl,
        retrievedAt,
        'The sourcing response did not contain a suppliers array.',
      );
    }

    const context = this.parseContext(retrievedAt);
    const warnings: string[] = [];
    const byId = new Map<string, Supplier>();
    for (const record of records) {
      const parsed = parseSupplier(record, context);
      if (parsed === undefined) {
        return invalidResponse(
          this.id,
          'sourcing',
          requestUrl,
          retrievedAt,
          'The sourcing response contained an invalid supplier record.',
        );
      }
      warnings.push(...parsed.warnings);
      // Last row wins so duplicated feed rows stay idempotent.
      byId.set(parsed.supplier.id, parsed.supplier);
    }

    const data = [...byId.values()].sort(compareSuppliers).slice(0, limit);
    if (data.length === 0) {
      return this.emptyResult('suppliers', requestUrl, retrievedAt);
    }

    const metadata = metadataFor(warnings);
    const resultContext = {
      sourceType: 'sourcing' as const,
      sourceUrl: requestUrl,
      retrievedAt,
      ...(metadata === undefined ? {} : { metadata }),
    };
    return warnings.length > 0
      ? partial(this.id, data, resultContext)
      : success(this.id, data, resultContext);
  }

  async getSupplierQuote(input: SupplierQuoteInput): Promise<ConnectorResult<SupplierQuote[]>> {
    const supplierId = input.supplierExternalId.trim();
    const retrievedAt = this.retrievedAt();

    if (supplierId === '') {
      return failed(this.id, 'A non-empty supplier id is required.', {
        sourceType: 'sourcing',
        retrievedAt,
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    let requestedCurrency: string | undefined;
    if (input.currency !== undefined) {
      requestedCurrency = input.currency.trim().toUpperCase();
      if (!CURRENCY_PATTERN.test(requestedCurrency)) {
        return failed(this.id, 'The requested currency must be a three-letter ISO-4217 code.', {
          sourceType: 'sourcing',
          retrievedAt,
          code: 'INVALID_INPUT',
          retryable: false,
        });
      }
      if (requestedCurrency !== this.quoteCurrency) {
        return unsupported(this.id, `quotes in ${requestedCurrency} (only ${this.quoteCurrency})`, {
          sourceType: 'sourcing',
          retrievedAt,
        });
      }
    }

    if (
      input.quantity !== undefined &&
      (!Number.isInteger(input.quantity) || input.quantity <= 0)
    ) {
      return failed(this.id, 'The requested quantity must be a positive integer.', {
        sourceType: 'sourcing',
        retrievedAt,
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    if (this.endpoint === undefined) {
      return this.notConfigured(retrievedAt);
    }

    const productId = input.productExternalId?.trim();
    const requestUrl = this.buildRequestUrl({
      supplierId,
      productId: productId === undefined || productId === '' ? undefined : productId,
      quantity: input.quantity === undefined ? undefined : String(input.quantity),
      currency: requestedCurrency,
    });
    if (requestUrl === undefined) {
      return this.invalidEndpoint(retrievedAt);
    }

    const outcome = await this.request(requestUrl);
    if (outcome.kind !== 'ok') {
      return this.failure(outcome, retrievedAt);
    }

    const root = asRecord(outcome.value);
    const records = root === undefined ? undefined : asArray(root['quotes']);
    if (records === undefined) {
      return invalidResponse(
        this.id,
        'sourcing',
        requestUrl,
        retrievedAt,
        'The sourcing response did not contain a quotes array.',
      );
    }

    const context = this.parseContext(retrievedAt);
    const byId = new Map<string, ParsedQuote>();
    for (const record of records) {
      const parsed = parseQuote(record, context);
      if (parsed === undefined) {
        return invalidResponse(
          this.id,
          'sourcing',
          requestUrl,
          retrievedAt,
          'The sourcing response contained an invalid quote record.',
        );
      }
      byId.set(parsed.quote.id, parsed);
    }

    const selected = [...byId.values()]
      .filter((parsed) => parsed.quote.supplierId === supplierId)
      .filter(
        (parsed) =>
          productId === undefined || productId === '' || parsed.quote.productId === productId,
      )
      .sort((left, right) => compareQuotes(left.quote, right.quote));
    if (selected.length === 0) {
      return this.emptyResult('quotes', requestUrl, retrievedAt);
    }

    const data = selected.map((parsed) => parsed.quote);
    const warnings = selected.flatMap((parsed) => parsed.warnings);

    const metadata = metadataFor(warnings);
    const resultContext = {
      sourceType: 'sourcing' as const,
      sourceUrl: requestUrl,
      retrievedAt,
      ...(metadata === undefined ? {} : { metadata }),
    };
    return warnings.length > 0
      ? partial(this.id, data, resultContext)
      : success(this.id, data, resultContext);
  }

  private parseContext(retrievedAt: string): ParseContext {
    return {
      platform: this.platform,
      quoteCurrency: this.quoteCurrency,
      retrievedAt,
      isSourceUrl: (url) => isHostedOn(url, this.sourceHosts),
    };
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
          'User-Agent': `open-product-scout/0.1 (connector: ${this.id})`,
        },
      },
      this.timeoutMs,
      this.now,
    );
  }

  private failure<T>(outcome: FetchJsonFailure, retrievedAt: string): ConnectorResult<T> {
    return mapHttpFailure<T>(this.id, 'sourcing', retrievedAt, outcome);
  }

  private notConfigured<T>(retrievedAt: string): ConnectorResult<T> {
    return unavailable(
      this.id,
      'No sourcing data endpoint is configured; this connector only reads an authorised JSON endpoint and never scrapes the marketplace.',
      { sourceType: 'sourcing', retrievedAt, retryable: false },
    );
  }

  private invalidEndpoint<T>(retrievedAt: string): ConnectorResult<T> {
    return failed(this.id, 'The configured sourcing endpoint is not a valid URL.', {
      sourceType: 'sourcing',
      retrievedAt,
      code: 'INVALID_CONFIGURATION',
      retryable: false,
    });
  }

  private emptyResult<T>(
    collection: string,
    sourceUrl: string,
    retrievedAt: string,
  ): ConnectorResult<T> {
    return unavailable(this.id, `The sourcing source returned no ${collection} for this request.`, {
      sourceType: 'sourcing',
      sourceUrl,
      retrievedAt,
      retryable: false,
    });
  }

  private retrievedAt(): string {
    return this.now().toISOString();
  }
}

export type AlibabaSourcingConnectorOptions = SourcingConnectorRuntimeOptions;

/**
 * Alibaba.com sourcing connector. Supplier and quote URLs must be on an
 * `alibaba.com` host; quotes are reported in USD by the configured feed.
 */
export class AlibabaSourcingConnector extends AuthorisedSourcingConnector {
  readonly id = 'alibaba';

  readonly source = 'alibaba';

  readonly capabilities = ALIBABA_SOURCING_CAPABILITIES;

  protected readonly platform = 'alibaba';

  protected readonly quoteCurrency = 'USD';

  protected readonly sourceHosts: readonly string[] = ['alibaba.com'];

  constructor(options: AlibabaSourcingConnectorOptions = {}) {
    super(options);
  }
}

export type Ali1688SourcingConnectorOptions = SourcingConnectorRuntimeOptions;

/**
 * 1688.com sourcing connector. Supplier and quote URLs must be on a `1688.com`
 * host; quotes are reported in CNY by the configured feed.
 */
export class Ali1688SourcingConnector extends AuthorisedSourcingConnector {
  readonly id = '1688';

  readonly source = '1688';

  readonly capabilities = ALI1688_SOURCING_CAPABILITIES;

  protected readonly platform = '1688';

  protected readonly quoteCurrency = 'CNY';

  protected readonly sourceHosts: readonly string[] = ['1688.com'];

  constructor(options: Ali1688SourcingConnectorOptions = {}) {
    super(options);
  }
}
