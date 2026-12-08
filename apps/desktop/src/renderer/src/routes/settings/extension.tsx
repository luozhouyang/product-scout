import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Input } from '@product-intelligence/ui/components/input';
import { Separator } from '@product-intelligence/ui/components/separator';
import { Skeleton } from '@product-intelligence/ui/components/skeleton';
import type {
  Browser,
  ExtensionBrowserStatus,
  ExtensionStatus,
  InstallNativeHostResult,
  UninstallNativeHostResult,
} from '@product-intelligence/contracts';
import { CircleAlert, CircleCheck, Plug, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';

const BROWSERS: readonly { id: Browser; label: string }[] = [
  { id: 'chrome', label: 'Chrome' },
  { id: 'chromium', label: 'Chromium' },
  { id: 'edge', label: 'Edge' },
  { id: 'brave', label: 'Brave' },
];

/**
 * The id is persisted by the desktop app (`userData/native-host/extension-id.json`)
 * after the user copies it from the loaded extension. `VITE_PI_EXTENSION_ID`
 * only seeds the input for CI/demo builds; it is not required at runtime.
 */
function readBuildExtensionId(): string {
  const configured = import.meta.env['VITE_PI_EXTENSION_ID'];
  return typeof configured === 'string' ? configured.trim() : '';
}

const BUILD_EXTENSION_ID = readBuildExtensionId();

interface ActionError {
  code?: string;
  message: string;
}

function toActionError(error: unknown, fallback: string): ActionError {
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
  return { message: fallback };
}

function browserStatus(
  status: ExtensionStatus | undefined,
  browser: Browser,
): ExtensionBrowserStatus | undefined {
  return status?.browsers?.find((entry) => entry.browser === browser);
}

function StatusCard({ status }: { status: ExtensionStatus | undefined }) {
  const t = useT();
  if (status === undefined) {
    return <Skeleton className="h-32 w-full rounded-xl" />;
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t('settings.extension.status.title')}</CardTitle>
        <CardDescription>{t('settings.extension.status.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status.connected ? 'default' : 'secondary'}>
            {status.connected
              ? t('settings.extension.status.connected')
              : t('settings.extension.status.disconnected')}
          </Badge>
          <Badge variant={status.installed ? 'outline' : 'secondary'}>
            {status.installed
              ? t('settings.extension.status.hostInstalled')
              : t('settings.extension.status.hostNotInstalled')}
          </Badge>
          {status.extensionVersion === undefined ? null : (
            <Badge variant="outline">
              {t('settings.extension.status.version', { version: status.extensionVersion })}
            </Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {status.connected
            ? t('settings.extension.status.connectedHint')
            : t('settings.extension.status.disconnectedHint')}
        </p>
      </CardContent>
    </Card>
  );
}

interface ExtensionSettingsPageProps {
  /** Override for tests; the route uses the build-time seed. */
  extensionId?: string;
}

type PendingAction =
  | { kind: 'install'; browser: Browser }
  | { kind: 'uninstall'; browser: Browser }
  | { kind: 'save-id' };

export function ExtensionSettingsPage({
  extensionId: buildExtensionId = BUILD_EXTENSION_ID,
}: ExtensionSettingsPageProps) {
  const t = useT();
  const { data, error, isLoading, refetch } = useIpcQuery('extension.getStatus');
  const [pending, setPending] = useState<PendingAction | undefined>(undefined);
  const [installResult, setInstallResult] = useState<InstallNativeHostResult | undefined>();
  const [uninstallResult, setUninstallResult] = useState<UninstallNativeHostResult | undefined>();
  const [actionError, setActionError] = useState<ActionError | undefined>(undefined);
  const [extensionIdInput, setExtensionIdInput] = useState('');
  const [savedId, setSavedId] = useState<string | undefined>(undefined);

  const activeExtensionId = data?.extensionId ?? savedId ?? buildExtensionId;

  useEffect(() => {
    if (activeExtensionId !== '' && extensionIdInput === '') {
      setExtensionIdInput(activeExtensionId);
    }
  }, [activeExtensionId, extensionIdInput]);

  const run = async (action: PendingAction, operation: () => Promise<void>): Promise<void> => {
    setPending(action);
    setActionError(undefined);
    setInstallResult(undefined);
    setUninstallResult(undefined);
    try {
      await operation();
      await refetch();
    } catch (caught) {
      setActionError(toActionError(caught, t('settings.extension.error.fallback')));
    } finally {
      setPending(undefined);
    }
  };

  const install = (browser: Browser, detected: boolean): void => {
    void run({ kind: 'install', browser }, async () => {
      const output = await invokeIpc('extension.installNativeHost', {
        browser,
        ...(detected ? {} : { force: true }),
      });
      setInstallResult(output);
    });
  };

  const uninstall = (browser: Browser): void => {
    void run({ kind: 'uninstall', browser }, async () => {
      const output = await invokeIpc('extension.uninstallNativeHost', { browser });
      setUninstallResult(output);
    });
  };

  const saveExtensionId = (): void => {
    void run({ kind: 'save-id' }, async () => {
      const output = await invokeIpc('extension.setExtensionId', {
        extensionId: extensionIdInput.trim(),
      });
      setSavedId(output.extensionId);
    });
  };

  return (
    <PageShell>
      <PageHeader
        title={t('settings.extension.title')}
        description={t('settings.extension.description')}
        actions={
          data === undefined ? null : (
            <Badge variant={data.connected ? 'default' : 'secondary'}>
              {data.connected
                ? t('settings.extension.badge.connected')
                : data.installed
                  ? t('settings.extension.badge.installed')
                  : t('settings.extension.badge.notInstalled')}
            </Badge>
          )
        }
      />

      {error !== null && error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{t('settings.extension.error.title')}</AlertTitle>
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
              {t('settings.extension.error.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {isLoading && data === undefined ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <StatusCard status={data} />
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>{t('settings.extension.id.title')}</CardTitle>
          <CardDescription>{t('settings.extension.id.description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              aria-label={t('settings.extension.id.aria')}
              value={extensionIdInput}
              placeholder={t('settings.extension.id.placeholder')}
              spellCheck={false}
              className="font-mono"
              onChange={(event) => setExtensionIdInput(event.target.value)}
            />
            <Button
              size="sm"
              disabled={pending !== undefined || extensionIdInput.trim().length === 0}
              onClick={saveExtensionId}
            >
              {pending?.kind === 'save-id'
                ? t('settings.extension.id.saving')
                : t('settings.extension.id.save')}
            </Button>
          </div>
          {activeExtensionId === '' ? (
            <p className="text-sm text-muted-foreground">
              {t('settings.extension.id.notConfigured')}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('settings.extension.id.active')}{' '}
              <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs">
                {activeExtensionId}
              </code>
            </p>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>{t('settings.extension.host.title')}</CardTitle>
          <CardDescription>{t('settings.extension.host.description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {BROWSERS.map((browser) => {
              const state = browserStatus(data, browser.id);
              const detected = state?.detected ?? false;
              const installed = state?.installed ?? false;
              const isPending =
                (pending?.kind === 'install' || pending?.kind === 'uninstall') &&
                pending.browser === browser.id;
              return (
                <div
                  key={browser.id}
                  className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{browser.label}</p>
                    <Badge variant={installed ? 'outline' : 'secondary'}>
                      {installed
                        ? t('settings.extension.host.installed')
                        : detected
                          ? t('settings.extension.host.detected')
                          : t('settings.extension.host.notDetected')}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={installed ? 'outline' : 'default'}
                      disabled={pending !== undefined}
                      onClick={() => install(browser.id, detected)}
                    >
                      {pending?.kind === 'install' && isPending
                        ? t('settings.extension.host.installing')
                        : installed
                          ? t('settings.extension.host.reinstall', { browser: browser.label })
                          : detected
                            ? t('settings.extension.host.install', { browser: browser.label })
                            : t('settings.extension.host.installAnyway', {
                                browser: browser.label,
                              })}
                    </Button>
                    {installed ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={pending !== undefined}
                        onClick={() => uninstall(browser.id)}
                      >
                        {pending?.kind === 'uninstall' && isPending
                          ? t('settings.extension.host.uninstalling')
                          : t('settings.extension.host.uninstall', { browser: browser.label })}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <Separator />

          {actionError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>
                {actionError.code ?? t('settings.extension.host.operationFailed')}
              </AlertTitle>
              <AlertDescription>{actionError.message}</AlertDescription>
            </Alert>
          )}

          {installResult === undefined ? null : (
            <Alert>
              <CircleCheck />
              <AlertTitle>{t('settings.extension.install.title')}</AlertTitle>
              <AlertDescription>
                <p>{t('settings.extension.install.manifest')}</p>
                <code className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs">
                  {installResult.manifestPath}
                </code>
                {installResult.socketPath === undefined ? null : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t('settings.extension.install.socket')}{' '}
                    <code className="font-mono">{installResult.socketPath}</code>
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {uninstallResult === undefined ? null : (
            <Alert>
              <CircleCheck />
              <AlertTitle>
                {uninstallResult.removed
                  ? t('settings.extension.uninstall.title')
                  : t('settings.extension.uninstall.noManifest')}
              </AlertTitle>
              <AlertDescription>
                <p>{uninstallResult.manifestPath}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {uninstallResult.configRemoved
                    ? t('settings.extension.uninstall.configRemoved')
                    : t('settings.extension.uninstall.configKept')}
                </p>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>{t('settings.extension.verify.title')}</CardTitle>
          <CardDescription>{t('settings.extension.verify.description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <div className="flex items-start gap-2">
            <Plug aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>{t('settings.extension.verify.popup')}</p>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>{t('settings.extension.verify.token')}</p>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
}
