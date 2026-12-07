/**
 * Locale-aware price parsing.
 *
 * Prices arrive as free text from marketplaces (`$19.99`, `1.234,56 €`,
 * `US$1,234.56`). The parser strips currency markers, decides the decimal
 * separator from the locale pattern, and returns a major-unit amount with an
 * ISO-4217 code. It deliberately refuses text without any currency signal so
 * phrases such as "Free shipping" or "30 day returns" are not read as prices.
 */

export interface ParsedPrice {
  amount: number;
  currency: string;
}

const CURRENCY_CODES = new Set([
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CNY',
  'CAD',
  'AUD',
  'NZD',
  'INR',
  'BRL',
  'MXN',
  'KRW',
  'SEK',
  'NOK',
  'DKK',
  'CHF',
  'PLN',
  'SGD',
  'HKD',
  'TWD',
  'TRY',
  'ZAR',
]);

const SYMBOL_CURRENCIES: Array<[string, string]> = [
  ['US$', 'USD'],
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['A$', 'AUD'],
  ['AU$', 'AUD'],
  ['NZ$', 'NZD'],
  ['R$', 'BRL'],
  ['MX$', 'MXN'],
  ['HK$', 'HKD'],
  ['S$', 'SGD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['¥', 'JPY'],
  ['￥', 'CNY'],
  ['₹', 'INR'],
  ['₩', 'KRW'],
  ['₽', 'RUB'],
  ['₺', 'TRY'],
  ['$', 'USD'],
];

/** Characters that may sit between the digits and the currency marker. */
const SEPARATOR_CHARS = /[\s\u00a0\u202f]/g;

function currencyFromCode(text: string): string | undefined {
  const upper = text.toUpperCase();
  for (const code of CURRENCY_CODES) {
    if (new RegExp(`(^|[^A-Z])${code}([^A-Z]|$)`).test(upper)) {
      return code;
    }
  }
  return undefined;
}

function currencyFromSymbol(text: string): string | undefined {
  for (const [symbol, currency] of SYMBOL_CURRENCIES) {
    if (text.includes(symbol)) {
      return currency;
    }
  }
  return undefined;
}

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW']);

/** Currencies whose conventional decimal separator is a comma. */
const COMMA_DECIMAL_CURRENCIES = new Set(['EUR', 'BRL', 'TRY', 'PLN', 'SEK', 'NOK', 'DKK', 'RUB']);

function decimalSeparatorFor(currency: string): '.' | ',' {
  return COMMA_DECIMAL_CURRENCIES.has(currency) ? ',' : '.';
}

/**
 * Splits a numeric string into an integer part and a decimal part based on the
 * last separator. `1,234.56`, `1.234,56` and `1234.56` all become 1234.56.
 *
 * A single separator followed by exactly three digits is ambiguous. It is
 * treated as a decimal fraction only when the separator matches the currency's
 * decimal convention (so `$19.999` is 19.999, not 19999); a repeated separator
 * or the opposite convention proves thousands grouping (`$1,234` ->
 * 1234, `1.234 €` -> 1234, `$1.234.567` -> 1234567).
 */
function parseAmount(digits: string, currency: string): number | undefined {
  const cleaned = digits.replace(/[^\d.,]/g, '');
  if (!/\d/.test(cleaned)) {
    return undefined;
  }

  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    const separatorIndex = Math.max(lastDot, lastComma);
    const separator = cleaned.charAt(separatorIndex);
    const fraction = cleaned.slice(separatorIndex + 1);
    const integer = cleaned.slice(0, separatorIndex).replace(/[.,]/g, '');

    if (fraction.length === 0 || fraction.length > 4) {
      return undefined;
    }

    const amount = Number(`${integer}.${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  const separatorIndex = Math.max(lastDot, lastComma);
  if (separatorIndex === -1) {
    const amount = Number(cleaned);
    return Number.isFinite(amount) ? amount : undefined;
  }

  const separator = cleaned.charAt(separatorIndex);
  const fraction = cleaned.slice(separatorIndex + 1);
  const groups = cleaned.split(separator);

  if (groups.length > 2) {
    // Repeated separators can only be thousands grouping.
    if (groups.slice(1).every((group) => group.length === 3)) {
      const amount = Number(groups.join(''));
      return Number.isFinite(amount) ? amount : undefined;
    }
    return undefined;
  }

  const integer = groups[0] ?? '';

  if (fraction.length === 0) {
    const amount = Number(integer);
    return Number.isFinite(amount) ? amount : undefined;
  }

  if (fraction.length <= 2) {
    const amount = Number(`${integer}.${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  if (fraction.length === 3) {
    if (ZERO_DECIMAL_CURRENCIES.has(currency)) {
      const amount = Number(`${integer}${fraction}`);
      return Number.isFinite(amount) ? amount : undefined;
    }

    if (separator === decimalSeparatorFor(currency)) {
      const amount = Number(`${integer}.${fraction}`);
      return Number.isFinite(amount) ? amount : undefined;
    }

    const amount = Number(`${integer}${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  if (fraction.length > 3 && fraction.length <= 4) {
    const amount = Number(`${integer}.${fraction}`);
    return Number.isFinite(amount) ? amount : undefined;
  }

  return undefined;
}

export function parsePrice(raw: string, currencyHint?: string): ParsedPrice | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }

  const text = raw.trim();
  if (text.length === 0) {
    return undefined;
  }

  const normalizedHint = currencyHint?.trim().toUpperCase();
  const hinted =
    normalizedHint !== undefined && CURRENCY_CODES.has(normalizedHint) ? normalizedHint : undefined;

  const code = currencyFromCode(text);
  const symbol = currencyFromSymbol(text);
  const currency = code ?? symbol ?? hinted;

  if (currency === undefined) {
    return undefined;
  }

  const amountText = text
    .replace(/US\$|CA\$|C\$|A\$|AU\$|NZ\$|R\$|MX\$|HK\$|S\$|[€£¥￥₹₩₽₺$]/g, ' ')
    .replace(SEPARATOR_CHARS, ' ')
    .trim();

  if (amountText.includes('-')) {
    return undefined;
  }

  const amount = parseAmount(amountText, currency);

  if (amount === undefined || !Number.isFinite(amount) || amount < 0) {
    return undefined;
  }

  return {
    amount,
    currency,
  };
}
