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

/**
 * Splits a numeric string into an integer part and a decimal part based on the
 * last separator. `1,234.56`, `1.234,56` and `1234.56` all become 1234.56.
 */
function parseAmount(digits: string): number | undefined {
  const cleaned = digits.replace(/[^\d.,]/g, '');
  if (!/\d/.test(cleaned)) {
    return undefined;
  }

  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');
  const separatorIndex = Math.max(lastDot, lastComma);

  if (separatorIndex === -1) {
    return Number(cleaned);
  }

  const separator = cleaned.charAt(separatorIndex);
  const fraction = cleaned.slice(separatorIndex + 1);
  const integer = cleaned.slice(0, separatorIndex).replace(/[.,]/g, '');
  const groups = cleaned.split(separator);

  const isGroupedThousands =
    fraction.length === 3 &&
    // `1.234` or `1,234` are thousands groups; `1.234.567` clearly too.
    (integer.length <= 3 || groups.length > 2 || groups.slice(1).every((g) => g.length === 3));

  // A single separator followed by exactly three digits is ambiguous. Treat it
  // as a thousands separator only when it looks like a valid grouping.
  if (isGroupedThousands && (groups.length > 2 || /^[1-9]\d{0,2}$/.test(integer))) {
    return Number(integer + fraction);
  }

  if (fraction.length === 0 || fraction.length > 4) {
    return undefined;
  }

  const combined = `${integer}.${fraction}`;
  const amount = Number(combined);
  return Number.isFinite(amount) ? amount : undefined;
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

  const amount = parseAmount(amountText);

  if (amount === undefined || !Number.isFinite(amount) || amount < 0) {
    return undefined;
  }

  return {
    amount: Math.round(amount * 100) / 100,
    currency,
  };
}
