import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Button } from '@product-intelligence/ui/components/button';
import { CircleAlert } from 'lucide-react';

import { PageHeader } from '../components/page-header';
import { PageShell } from '../components/page-shell';
import { redactFailureReason } from '../components/task-diagnostics';
import { SupplierList } from '../features/sourcing/supplier-list';
import { SupplierQuoteTable } from '../features/sourcing/supplier-quote-table';
import { useIpcQuery } from '../hooks/use-ipc-query';

function errorCode(error: Error | null | undefined): string | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && code.length > 0 ? code : undefined;
}

function errorMessage(error: Error | null | undefined): string {
  return redactFailureReason(error?.message) ?? 'The sourcing data could not be loaded.';
}

/**
 * Sourcing route (§15.6).
 *
 * Suppliers come from `sourcing.listSuppliers` and quotes from
 * `sourcing.getQuotes`; the page never fabricates a supplier or quote. Both
 * channels fail independently, so the first error is surfaced with its code
 * and a retry that refetches both queries.
 */
export function SourcingPage() {
  const suppliersQuery = useIpcQuery('sourcing.listSuppliers', { limit: 100 });
  const quotesQuery = useIpcQuery('sourcing.getQuotes', {});
  const error = suppliersQuery.error ?? quotesQuery.error;
  const unavailable = error !== null && error !== undefined;
  const code = errorCode(error);

  return (
    <PageShell>
      <PageHeader
        title="Sourcing"
        description="Track suppliers, quotes and lead times for shortlisted products."
      />

      {unavailable ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>
            {code === 'NOT_IMPLEMENTED'
              ? 'Sourcing is not available yet'
              : 'Could not load sourcing data'}
          </AlertTitle>
          <AlertDescription>
            <p>{errorMessage(error)}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                void suppliersQuery.refetch();
                void quotesQuery.refetch();
              }}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <section aria-labelledby="sourcing-suppliers-heading" className="flex flex-col gap-3">
            <h2 id="sourcing-suppliers-heading" className="text-lg font-semibold">
              Suppliers
            </h2>
            <SupplierList
              suppliers={suppliersQuery.data ?? []}
              isLoading={suppliersQuery.isLoading && suppliersQuery.data === undefined}
            />
          </section>

          <section aria-labelledby="sourcing-quotes-heading" className="flex flex-col gap-3">
            <h2 id="sourcing-quotes-heading" className="text-lg font-semibold">
              Quotes
            </h2>
            <SupplierQuoteTable
              quotes={quotesQuery.data ?? []}
              isLoading={quotesQuery.isLoading && quotesQuery.data === undefined}
            />
          </section>
        </>
      )}
    </PageShell>
  );
}
