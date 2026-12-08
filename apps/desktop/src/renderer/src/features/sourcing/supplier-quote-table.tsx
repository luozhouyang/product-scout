import type { SupplierQuote } from '@product-intelligence/contracts';
import { Badge } from '@product-intelligence/ui/components/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@product-intelligence/ui/components/table';

import { EmptyState } from '../../components/empty-state';

/** Quotes older than this are surfaced as stale in the sourcing table. */
export const QUOTE_STALE_AFTER_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1_000;

export function formatQuoteVerifiedAt(value: string | undefined): string {
  if (value === undefined || value === '') {
    return 'Not verified';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().slice(0, 10);
}

/**
 * A quote without a verification date cannot be confirmed as current, so it is
 * treated as stale rather than silently trusted.
 */
export function isQuoteStale(quote: SupplierQuote, now: Date = new Date()): boolean {
  if (quote.verifiedAt === undefined) {
    return true;
  }
  const verifiedAt = new Date(quote.verifiedAt);
  if (Number.isNaN(verifiedAt.getTime())) {
    return true;
  }
  return now.getTime() - verifiedAt.getTime() > QUOTE_STALE_AFTER_DAYS * DAY_MS;
}

export function formatQuotePrice(quote: SupplierQuote): string {
  return `${quote.currency} ${quote.unitPrice.toFixed(2)}`;
}

export interface SupplierQuoteTableProps {
  quotes: readonly SupplierQuote[];
  isLoading?: boolean | undefined;
  /** Human-readable, already-redacted error text. */
  error?: string | null | undefined;
  /** Injectable clock for deterministic staleness in tests and previews. */
  now?: Date | undefined;
}

/**
 * Supplier quote table.
 *
 * It shows only quotes returned by `sourcing.getQuotes` and flags any quote
 * whose verification date is missing or older than the stale window, so an old
 * price is never presented as current.
 */
export function SupplierQuoteTable({ quotes, isLoading, error, now }: SupplierQuoteTableProps) {
  if (isLoading === true) {
    return <EmptyState title="Loading quotes…" />;
  }

  if (error !== undefined && error !== null) {
    return <EmptyState title="Quotes unavailable" description={error} />;
  }

  if (quotes.length === 0) {
    return (
      <EmptyState
        title="No supplier quotes"
        description="Unit prices captured from supplier pages appear here with their MOQ, lead time and verification date."
      />
    );
  }

  const clock = now ?? new Date();

  return (
    <Table aria-label="Supplier quotes">
      <TableHeader>
        <TableRow>
          <TableHead>Supplier</TableHead>
          <TableHead>Unit price</TableHead>
          <TableHead>MOQ</TableHead>
          <TableHead>Lead time</TableHead>
          <TableHead>Source URL</TableHead>
          <TableHead>Verified at</TableHead>
          <TableHead>Freshness</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {quotes.map((quote) => {
          const stale = isQuoteStale(quote, clock);
          return (
            <TableRow key={quote.id}>
              <TableCell className="font-mono text-xs">{quote.supplierId}</TableCell>
              <TableCell>{formatQuotePrice(quote)}</TableCell>
              <TableCell>{quote.minimumOrderQuantity.toLocaleString()}</TableCell>
              <TableCell>
                {quote.leadTimeDays === undefined
                  ? 'Not stated'
                  : `${quote.leadTimeDays.toLocaleString()} ${
                      quote.leadTimeDays === 1 ? 'day' : 'days'
                    }`}
              </TableCell>
              <TableCell>
                {quote.sourceUrl === undefined ? (
                  'Not provided'
                ) : (
                  <a
                    className="underline underline-offset-3"
                    href={quote.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {quote.sourceUrl}
                  </a>
                )}
              </TableCell>
              <TableCell>{formatQuoteVerifiedAt(quote.verifiedAt)}</TableCell>
              <TableCell>
                <Badge variant={stale ? 'destructive' : 'outline'}>
                  {stale ? 'Stale' : 'Current'}
                </Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
