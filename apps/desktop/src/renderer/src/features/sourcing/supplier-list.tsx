import type { Supplier } from '@product-intelligence/contracts';
import { Badge } from '@product-intelligence/ui/components/badge';

import { EmptyState } from '../../components/empty-state';

type SupplierVerificationStatus = Supplier['verificationStatus'];

const VERIFICATION_LABELS: Record<SupplierVerificationStatus, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  stale: 'Stale',
};

const VERIFICATION_VARIANTS: Record<
  SupplierVerificationStatus,
  'secondary' | 'outline' | 'destructive'
> = {
  verified: 'secondary',
  unverified: 'outline',
  stale: 'destructive',
};

export function supplierVerificationLabel(status: SupplierVerificationStatus): string {
  return VERIFICATION_LABELS[status];
}

export interface SupplierListProps {
  suppliers: readonly Supplier[];
  isLoading?: boolean | undefined;
  /** Human-readable, already-redacted error text. */
  error?: string | null | undefined;
}

function optionalText(value: string | undefined): string {
  return value === undefined || value.trim() === '' ? 'Not stated' : value;
}

function optionalCount(value: number | undefined): string {
  return value === undefined ? 'Not stated' : value.toLocaleString();
}

function optionalLeadTime(value: number | undefined): string {
  if (value === undefined) {
    return 'Not stated';
  }
  return `${value.toLocaleString()} ${value === 1 ? 'day' : 'days'}`;
}

/**
 * Supplier list for the sourcing workspace.
 *
 * It renders only suppliers returned by `sourcing.listSuppliers`; missing
 * optional fields are shown as "Not stated" and an empty response stays an
 * explicit empty state instead of a synthesized supplier.
 */
export function SupplierList({ suppliers, isLoading, error }: SupplierListProps) {
  if (isLoading === true) {
    return <EmptyState title="Loading suppliers…" />;
  }

  if (error !== undefined && error !== null) {
    return <EmptyState title="Suppliers unavailable" description={error} />;
  }

  if (suppliers.length === 0) {
    return (
      <EmptyState
        title="No supplier data"
        description="Suppliers captured from sourcing research appear here with their verification status."
      />
    );
  }

  return (
    <ul aria-label="Suppliers" className="flex flex-col gap-3">
      {suppliers.map((supplier) => (
        <li key={supplier.id} className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{supplier.name}</span>
            <Badge variant={VERIFICATION_VARIANTS[supplier.verificationStatus]}>
              {supplierVerificationLabel(supplier.verificationStatus)}
            </Badge>
          </div>

          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Platform</dt>
              <dd className="truncate text-sm">{optionalText(supplier.platform)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Country</dt>
              <dd className="truncate text-sm">{optionalText(supplier.country)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">MOQ</dt>
              <dd className="truncate text-sm">{optionalCount(supplier.minimumOrderQuantity)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Lead time</dt>
              <dd className="truncate text-sm">{optionalLeadTime(supplier.leadTimeDays)}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2 xl:col-span-4">
              <dt className="text-xs text-muted-foreground">URL</dt>
              <dd className="truncate text-sm">
                {supplier.url === undefined ? (
                  'Not stated'
                ) : (
                  <a
                    className="underline underline-offset-3"
                    href={supplier.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {supplier.url}
                  </a>
                )}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
