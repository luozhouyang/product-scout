import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Skeleton } from '@product-intelligence/ui/components/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@product-intelligence/ui/components/table';
import type { Platform } from '@product-intelligence/contracts';
import { CircleAlert, CircleCheck, CircleMinus, Store } from 'lucide-react';
import { useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';

const CAPABILITY_COLUMNS = [
  { key: 'searchProducts', label: 'Search' },
  { key: 'getProductDetail', label: 'Listing detail' },
  { key: 'getSellerDetail', label: 'Seller detail' },
  { key: 'getReviews', label: 'Reviews' },
  { key: 'getSearchMetrics', label: 'Search metrics' },
  { key: 'getSalesMetrics', label: 'Sales metrics' },
] as const;

type CapabilityKey = (typeof CAPABILITY_COLUMNS)[number]['key'];

interface DocumentedPlatform {
  readonly key: string;
  readonly label: string;
  readonly capabilities: Readonly<Record<CapabilityKey, boolean>>;
  readonly limitation: string;
}

/**
 * Documented connector capabilities, mirroring
 * `packages/connectors/src/{etsy,temu}/capabilities.ts`. This is a static
 * reference matrix, not live platform status: the database owns the enabled
 * flag and a missing capability means the connector reports `unsupported`
 * rather than inferring a value from scraped counts.
 */
const DOCUMENTED_PLATFORMS: readonly DocumentedPlatform[] = [
  {
    key: 'etsy',
    label: 'Etsy',
    capabilities: {
      searchProducts: true,
      getProductDetail: true,
      getSellerDetail: true,
      getReviews: true,
      getSearchMetrics: false,
      getSalesMetrics: false,
    },
    limitation: 'Search and sales metrics stay unsupported; they are never inferred from results.',
  },
  {
    key: 'temu',
    label: 'Temu',
    capabilities: {
      searchProducts: true,
      getProductDetail: true,
      getSellerDetail: false,
      getReviews: true,
      getSearchMetrics: false,
      getSalesMetrics: false,
    },
    limitation: 'No seller page extraction, search metrics or sales metrics.',
  },
];

interface ActionError {
  code?: string;
  message: string;
}

function toActionError(error: unknown): ActionError {
  if (isIpcClientError(error)) {
    return {
      code: error.code,
      message: error.message === '' ? error.code : error.message,
    };
  }
  if (error instanceof Error && error.message !== '') {
    const code = (error as { code?: unknown }).code;
    return {
      ...(typeof code === 'string' ? { code } : {}),
      message: error.message,
    };
  }
  return { message: 'The platform could not be updated.' };
}

function PlatformRow({
  platform,
  pending,
  onToggle,
}: {
  platform: Platform;
  pending: boolean;
  onToggle: (platform: Platform) => void;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{platform.displayName}</CardTitle>
        <CardDescription>
          <code className="font-mono text-xs">{platform.name || platform.id}</code>
        </CardDescription>
        <CardAction>
          <Badge variant={platform.enabled ? 'default' : 'secondary'}>
            {platform.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-sm text-muted-foreground">
          {platform.enabled
            ? 'Allowed to be requested by collection and research runs. This is local configuration, not a guarantee: requests can still fail and unsupported capabilities stay unsupported.'
            : 'Not requested by collection and research runs. Enable it to allow requests; unsupported capabilities stay unsupported either way.'}
        </p>
        <Button
          size="sm"
          variant={platform.enabled ? 'outline' : 'default'}
          disabled={pending}
          aria-pressed={platform.enabled}
          onClick={() => onToggle(platform)}
        >
          {pending
            ? 'Updating…'
            : platform.enabled
              ? `Disable ${platform.displayName}`
              : `Enable ${platform.displayName}`}
        </Button>
      </CardContent>
    </Card>
  );
}

export function PlatformSettings() {
  const { data, error, isLoading, refetch } = useIpcQuery('platforms.list');
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [actionError, setActionError] = useState<ActionError | undefined>(undefined);

  const toggle = (platform: Platform): void => {
    setPendingIds((current) => {
      const next = new Set(current);
      next.add(platform.id);
      return next;
    });
    setActionError(undefined);
    void (async () => {
      try {
        await invokeIpc('platforms.setEnabled', {
          id: platform.id,
          enabled: !platform.enabled,
        });
        await refetch();
      } catch (caught) {
        setActionError(toActionError(caught));
      } finally {
        setPendingIds((current) => {
          const next = new Set(current);
          next.delete(platform.id);
          return next;
        });
      }
    })();
  };

  const enabledCount = data?.filter((platform) => platform.enabled).length ?? 0;

  return (
    <PageShell>
      <PageHeader
        title="Platforms"
        description="Choose which marketplaces this workspace may request during collection and research. The list is stored locally."
        actions={
          data === undefined ? null : (
            <Badge variant="outline">
              {enabledCount} of {data.length} enabled
            </Badge>
          )
        }
      />

      {error !== null && error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Platform catalogue unavailable</AlertTitle>
          <AlertDescription>
            <p>{error.message}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                void refetch();
              }}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {isLoading && data === undefined ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : data === undefined ? null : data.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No platforms configured"
          description="The platform catalogue is empty. Supported marketplaces appear here once they are added to the local database."
        />
      ) : (
        <section aria-label="Platform status" className="flex flex-col gap-3">
          {data.map((platform) => (
            <PlatformRow
              key={platform.id}
              platform={platform}
              pending={pendingIds.has(platform.id)}
              onToggle={toggle}
            />
          ))}
        </section>
      )}

      {actionError === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{actionError.code ?? 'Platform update failed'}</AlertTitle>
          <AlertDescription>{actionError.message}</AlertDescription>
        </Alert>
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>Connector capability matrix</CardTitle>
          <CardDescription>
            Documented connector capabilities, not live status. A missing capability is reported as
            unsupported instead of being inferred from whatever the page happens to show.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <CircleCheck aria-hidden="true" className="size-3.5" />
              Supported
            </span>
            <span className="inline-flex items-center gap-1">
              <CircleMinus aria-hidden="true" className="size-3.5" />
              Not supported
            </span>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Platform</TableHead>
                {CAPABILITY_COLUMNS.map((column) => (
                  <TableHead key={column.key}>{column.label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {DOCUMENTED_PLATFORMS.map((documented) => (
                <TableRow key={documented.key}>
                  <TableCell className="whitespace-normal">
                    <p className="font-medium">{documented.label}</p>
                    <p className="max-w-xs text-xs text-muted-foreground">
                      {documented.limitation}
                    </p>
                  </TableCell>
                  {CAPABILITY_COLUMNS.map((column) => {
                    const supported = documented.capabilities[column.key];
                    return (
                      <TableCell key={column.key}>
                        <span className="inline-flex items-center">
                          {supported ? (
                            <CircleCheck aria-hidden="true" className="size-4 text-foreground" />
                          ) : (
                            <CircleMinus
                              aria-hidden="true"
                              className="size-4 text-muted-foreground"
                            />
                          )}
                          <span className="sr-only">
                            {supported ? 'Supported' : 'Not supported'}
                          </span>
                        </span>
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </PageShell>
  );
}
