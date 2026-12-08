import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Skeleton } from '@product-intelligence/ui/components/skeleton';
import type { McpServerSummary } from '@product-intelligence/contracts';
import { CircleAlert, CircleCheck, Plug } from 'lucide-react';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { EmptyState } from '../../components/empty-state';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';

type TestNotice =
  | { serverId: string; status: 'running' }
  | { serverId: string; status: 'ok'; toolCount: number; latencyMs: number }
  | { serverId: string; status: 'error'; message: string };

function describeError(error: unknown, fallback: string): string {
  if (isIpcClientError(error)) {
    return error.message === '' ? error.code : error.message;
  }
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return fallback;
}

/** Header names that already have a value in the secret store; never the values. */
function storedSecretHeaders(server: McpServerSummary): string[] {
  return Object.entries(server.hasSecret)
    .filter(([, stored]) => stored)
    .map(([header]) => header);
}

function TestResult({ notice }: { notice: TestNotice | undefined }) {
  const t = useT();
  if (notice === undefined || notice.status === 'running') {
    return null;
  }
  if (notice.status === 'ok') {
    return (
      <Alert>
        <CircleCheck />
        <AlertTitle>{t('settings.mcp.test.title')}</AlertTitle>
        <AlertDescription>{`${notice.toolCount} tools · ${notice.latencyMs} ms`}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>{t('settings.mcp.test.title')}</AlertTitle>
      <AlertDescription>{notice.message}</AlertDescription>
    </Alert>
  );
}

function McpServerCard({
  server,
  notice,
  testing,
  toggling,
  onTest,
  onToggle,
}: {
  server: McpServerSummary;
  notice: TestNotice | undefined;
  testing: boolean;
  toggling: boolean;
  onTest: () => void;
  onToggle: () => void;
}) {
  const t = useT();
  const secrets = storedSecretHeaders(server);

  return (
    <Card size="sm">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{server.name}</CardTitle>
          <Badge variant="outline">{server.transport}</Badge>
          <Badge variant={server.enabled ? 'default' : 'secondary'}>
            {server.enabled ? t('settings.mcp.card.enabled') : t('settings.mcp.card.disabled')}
          </Badge>
          <Badge variant="outline">
            {t('settings.mcp.card.tools', {
              exposed: server.exposedCount,
              total: server.toolCount,
            })}
          </Badge>
        </div>
        <CardDescription>
          <code className="break-all font-mono text-xs text-foreground">{server.url}</code>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {t('settings.mcp.card.approval')}{' '}
          <code className="font-mono text-xs text-foreground">{server.approvalMode}</code>
        </p>
        <div className="text-sm text-muted-foreground">
          <p>{t('settings.mcp.card.secrets')}</p>
          {secrets.length === 0 ? (
            <p className="text-xs">{t('settings.mcp.card.noSecrets')}</p>
          ) : (
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {secrets.map((header) => (
                <li key={header}>
                  <code className="font-mono text-xs text-foreground">{header}</code>
                </li>
              ))}
            </ul>
          )}
        </div>
        {server.lastError === undefined ? null : (
          <p className="text-xs text-destructive">{server.lastError}</p>
        )}
        <TestResult notice={notice} />
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline" size="sm" disabled={testing || toggling} onClick={onTest}>
          {testing ? t('settings.mcp.action.testing') : t('settings.mcp.action.test')}
        </Button>
        <Button
          variant={server.enabled ? 'outline' : 'default'}
          size="sm"
          disabled={testing || toggling}
          aria-pressed={server.enabled}
          onClick={onToggle}
        >
          {server.enabled ? t('settings.mcp.action.disable') : t('settings.mcp.action.enable')}
        </Button>
      </CardFooter>
    </Card>
  );
}

export function McpServerSettings() {
  const t = useT();
  const { data, error, isLoading, refetch } = useIpcQuery('mcp.listServers');
  const [notice, setNotice] = useState<TestNotice | undefined>(undefined);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [togglePendingIds, setTogglePendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (noticeTimer.current !== undefined) {
        clearTimeout(noticeTimer.current);
      }
    };
  }, []);

  const scheduleClear = (): void => {
    if (noticeTimer.current !== undefined) {
      clearTimeout(noticeTimer.current);
    }
    noticeTimer.current = setTimeout(() => {
      setNotice(undefined);
    }, 6000);
  };

  const markPending = (
    setter: Dispatch<SetStateAction<ReadonlySet<string>>>,
    id: string,
    pending: boolean,
  ): void => {
    setter((current) => {
      const next = new Set(current);
      if (pending) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const test = async (server: McpServerSummary): Promise<void> => {
    if (noticeTimer.current !== undefined) {
      clearTimeout(noticeTimer.current);
    }
    setActionError(undefined);
    setNotice({ serverId: server.id, status: 'running' });
    markPending(setPendingIds, server.id, true);
    try {
      const result = await invokeIpc('mcp.testServer', { id: server.id });
      if (result.ok) {
        setNotice({
          serverId: server.id,
          status: 'ok',
          toolCount: result.toolCount,
          latencyMs: result.latencyMs,
        });
      } else {
        setNotice({
          serverId: server.id,
          status: 'error',
          message: result.error ?? t('settings.mcp.error.title'),
        });
      }
    } catch (caught) {
      setNotice({
        serverId: server.id,
        status: 'error',
        message: describeError(caught, t('settings.mcp.error.title')),
      });
    } finally {
      markPending(setPendingIds, server.id, false);
      scheduleClear();
    }
  };

  const toggle = async (server: McpServerSummary): Promise<void> => {
    setActionError(undefined);
    markPending(setTogglePendingIds, server.id, true);
    try {
      await invokeIpc('mcp.saveServer', { id: server.id, enabled: !server.enabled });
      await refetch();
    } catch (caught) {
      setActionError(describeError(caught, t('settings.mcp.error.title')));
    } finally {
      markPending(setTogglePendingIds, server.id, false);
    }
  };

  const servers = data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <CircleAlert />
        <AlertTitle>{t('settings.mcp.trust.title')}</AlertTitle>
        <AlertDescription>{t('settings.mcp.trust.description')}</AlertDescription>
      </Alert>

      {error !== null && error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{t('settings.mcp.error.title')}</AlertTitle>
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
              {t('settings.platforms.error.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{t('settings.mcp.error.title')}</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {isLoading && data === undefined ? (
        <Skeleton
          role="status"
          aria-label={t('settings.mcp.loading')}
          className="h-40 w-full rounded-xl"
        />
      ) : data !== undefined && servers.length === 0 ? (
        <EmptyState icon={Plug} title={t('settings.mcp.empty')} />
      ) : (
        <div className="flex flex-col gap-3">
          {servers.map((server) => (
            <McpServerCard
              key={server.id}
              server={server}
              notice={notice?.serverId === server.id ? notice : undefined}
              testing={pendingIds.has(server.id)}
              toggling={togglePendingIds.has(server.id)}
              onTest={() => {
                void test(server);
              }}
              onToggle={() => {
                void toggle(server);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
