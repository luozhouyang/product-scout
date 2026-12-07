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
import { Separator } from '@product-intelligence/ui/components/separator';
import { Skeleton } from '@product-intelligence/ui/components/skeleton';
import type { DatabaseBackupResult } from '@product-intelligence/contracts';
import { CircleAlert, CircleCheck, DatabaseZap } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';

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
  return { message: 'The database backup failed.' };
}

/** Human-readable byte size; keeps small values exact and rounds large ones. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const unit = units[exponent] ?? 'B';
  const value = bytes / 1024 ** exponent;
  const rounded = value >= 10 ? Math.round(value) : Number(value.toFixed(1));
  return `${rounded} ${unit}`;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:items-start">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

export function DatabaseSettings() {
  const { data, error, isLoading, refetch } = useIpcQuery('database.getInfo');
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupResult, setBackupResult] = useState<DatabaseBackupResult | undefined>(undefined);
  const [backupError, setBackupError] = useState<ActionError | undefined>(undefined);

  const backupNow = (): void => {
    setIsBackingUp(true);
    setBackupError(undefined);
    setBackupResult(undefined);
    void (async () => {
      try {
        const result = await invokeIpc('database.backup', {});
        setBackupResult(result);
      } catch (caught) {
        setBackupError(toActionError(caught));
      } finally {
        setIsBackingUp(false);
      }
    })();
  };

  return (
    <PageShell>
      <PageHeader
        title="Database"
        description="Inspect the local SQLite store and create an on-demand backup."
        actions={
          data === undefined ? null : (
            <Badge variant={data.walMode ? 'default' : 'secondary'}>
              {data.walMode ? 'WAL enabled' : 'WAL disabled'}
            </Badge>
          )
        }
      />

      {error !== null && error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Database diagnostics unavailable</AlertTitle>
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
        <Skeleton className="h-56 w-full rounded-xl" />
      ) : data === undefined ? null : (
        <Card size="sm">
          <CardHeader>
            <CardTitle>Local store</CardTitle>
            <CardDescription>
              Values come from the live SQLite handle and its files on disk.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-3">
              <InfoRow label="Path">
                <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs">
                  {data.path}
                </code>
              </InfoRow>
              <Separator />
              <InfoRow label="Size">{formatBytes(data.sizeBytes)}</InfoRow>
              <InfoRow label="Journal mode">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={data.walMode ? 'default' : 'secondary'}>
                    {data.walMode ? 'WAL enabled' : 'WAL disabled'}
                  </Badge>
                  <span className="text-sm text-muted-foreground">
                    {data.walMode
                      ? 'Readers can continue while a write is in progress.'
                      : 'The database is not using write-ahead logging.'}
                  </span>
                </div>
              </InfoRow>
              <InfoRow label="Schema version">
                <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs">
                  {data.schemaVersion}
                </code>
              </InfoRow>
            </dl>
          </CardContent>
        </Card>
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>Backups</CardTitle>
          <CardDescription>
            Create a consistent copy of the local database. The backup service writes a temporary
            file and renames it into place, so a failure cannot overwrite an existing backup.
          </CardDescription>
          <CardAction>
            <Button size="sm" disabled={isBackingUp} onClick={backupNow}>
              {isBackingUp ? 'Backing up…' : 'Backup now'}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {backupError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>{backupError.code ?? 'Backup failed'}</AlertTitle>
              <AlertDescription>{backupError.message}</AlertDescription>
            </Alert>
          )}

          {backupResult === undefined ? (
            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <DatabaseZap aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p>
                No backup created in this session. The current IPC contract reports the latest
                manual backup, not backup history.
              </p>
            </div>
          ) : (
            <Alert>
              <CircleCheck />
              <AlertTitle>Backup created</AlertTitle>
              <AlertDescription>
                <code className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs">
                  {backupResult.filePath}
                </code>
                <p className="mt-2">
                  {formatBytes(backupResult.sizeBytes)} ·{' '}
                  <time dateTime={backupResult.createdAt}>
                    {formatTimestamp(backupResult.createdAt)}
                  </time>
                </p>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}
