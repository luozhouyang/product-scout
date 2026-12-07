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
import { Separator } from '@product-intelligence/ui/components/separator';
import { Skeleton } from '@product-intelligence/ui/components/skeleton';
import type {
  Browser,
  ExtensionStatus,
  InstallNativeHostResult,
} from '@product-intelligence/contracts';
import { CircleAlert, CircleCheck, Plug, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';

const BROWSERS: readonly { id: Browser; label: string }[] = [
  { id: 'chrome', label: 'Chrome' },
  { id: 'chromium', label: 'Chromium' },
  { id: 'edge', label: 'Edge' },
  { id: 'brave', label: 'Brave' },
];

/**
 * The extension id is not checked in: an unpacked build gets a path-derived
 * id, and a store build gets one at publish time. Define
 * `VITE_PI_EXTENSION_ID` at build time (and `PI_EXTENSION_ID` for the desktop
 * process) so both sides agree; without it the page says so instead of
 * displaying a fabricated id.
 */
function readConfiguredExtensionId(): string {
  const configured = import.meta.env['VITE_PI_EXTENSION_ID'];
  return typeof configured === 'string' ? configured.trim() : '';
}

const CONFIGURED_EXTENSION_ID = readConfiguredExtensionId();

interface ActionError {
  code?: string;
  message: string;
}

function toActionError(error: unknown): ActionError {
  if (isIpcClientError(error)) {
    return error.message === ''
      ? { code: error.code, message: error.code }
      : {
          code: error.code,
          message: error.message,
        };
  }
  if (error instanceof Error && error.message !== '') {
    const code = (error as { code?: unknown }).code;
    return {
      ...(typeof code === 'string' ? { code } : {}),
      message: error.message,
    };
  }
  return { message: 'The native host operation failed.' };
}

function StatusCard({ status }: { status: ExtensionStatus | undefined }) {
  if (status === undefined) {
    return <Skeleton className="h-32 w-full rounded-xl" />;
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Native messaging host</CardTitle>
        <CardDescription>
          Chrome launches the packaged host, which connects to the desktop app over a local socket.
          Nothing leaves this machine.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status.connected ? 'default' : 'secondary'}>
            {status.connected ? 'Connected' : 'Disconnected'}
          </Badge>
          <Badge variant={status.installed ? 'outline' : 'secondary'}>
            {status.installed ? 'Host installed' : 'Host not installed'}
          </Badge>
          {status.browser === undefined ? null : (
            <Badge variant="outline">Detected: {status.browser}</Badge>
          )}
          {status.extensionVersion === undefined ? null : (
            <Badge variant="outline">Extension {status.extensionVersion}</Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {status.connected
            ? 'The extension is connected. Collection tasks can be sent from research pages.'
            : 'Load the extension, then open its popup. It reconnects automatically once the host is installed.'}
        </p>
      </CardContent>
    </Card>
  );
}

interface ExtensionSettingsPageProps {
  /** Override for tests; the route uses the build-time value. */
  extensionId?: string;
}

export function ExtensionSettingsPage({
  extensionId = CONFIGURED_EXTENSION_ID,
}: ExtensionSettingsPageProps) {
  const { data, error, isLoading, refetch } = useIpcQuery('extension.getStatus');
  const [pendingBrowser, setPendingBrowser] = useState<Browser | undefined>(undefined);
  const [result, setResult] = useState<InstallNativeHostResult | undefined>(undefined);
  const [actionError, setActionError] = useState<ActionError | undefined>(undefined);

  const install = async (browser: Browser): Promise<void> => {
    setPendingBrowser(browser);
    setResult(undefined);
    setActionError(undefined);
    try {
      const output = await invokeIpc('extension.installNativeHost', { browser });
      setResult(output);
      await refetch();
    } catch (caught) {
      setActionError(toActionError(caught));
    } finally {
      setPendingBrowser(undefined);
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="Browser Extension"
        description="Pair the collector extension with this desktop app and verify the native messaging bridge."
        actions={
          data === undefined ? null : (
            <Badge variant={data.connected ? 'default' : 'secondary'}>
              {data.connected ? 'Connected' : data.installed ? 'Installed' : 'Not installed'}
            </Badge>
          )
        }
      />

      {error !== null && error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Extension status unavailable</AlertTitle>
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
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <StatusCard status={data} />
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>Extension ID</CardTitle>
          <CardDescription>
            Allowed native-messaging origins must match the loaded extension exactly.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {extensionId === '' ? (
            <p className="text-sm text-muted-foreground">
              Not configured. Build the extension, copy its ID, then set
              <code className="mx-1 rounded bg-muted px-1 py-0.5 text-xs">
                VITE_PI_EXTENSION_ID
              </code>
              and
              <code className="mx-1 rounded bg-muted px-1 py-0.5 text-xs">PI_EXTENSION_ID</code>
              before packaging.
            </p>
          ) : (
            <code className="break-all rounded-md bg-muted px-2 py-1 font-mono text-xs">
              {extensionId}
            </code>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Install the native host</CardTitle>
          <CardDescription>
            Install for the browser where you loaded the extension. The manifest is written only for
            a browser profile that exists on this machine.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {BROWSERS.map((browser) => {
              const isInstalled = data?.browser === browser.id && data.installed;
              return (
                <div
                  key={browser.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{browser.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {isInstalled ? 'Manifest installed' : 'Install to register the host'}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={isInstalled ? 'outline' : 'default'}
                    disabled={pendingBrowser !== undefined}
                    onClick={() => {
                      void install(browser.id);
                    }}
                  >
                    {pendingBrowser === browser.id
                      ? 'Installing…'
                      : isInstalled
                        ? 'Reinstall'
                        : `Install for ${browser.label}`}
                  </Button>
                </div>
              );
            })}
          </div>

          <Separator />

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">Remove the host</p>
              <p className="text-xs text-muted-foreground">
                The desktop uninstall channel is not available in this build. The installer service
                already supports it; wire it before enabling this action.
              </p>
            </div>
            <Button size="sm" variant="outline" disabled>
              Uninstall
            </Button>
          </div>

          {actionError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>{actionError.code ?? 'Install failed'}</AlertTitle>
              <AlertDescription>{actionError.message}</AlertDescription>
            </Alert>
          )}

          {result === undefined ? null : (
            <Alert>
              <CircleCheck />
              <AlertTitle>Native host installed</AlertTitle>
              <AlertDescription>
                <p>Manifest written to:</p>
                <code className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs">
                  {result.manifestPath}
                </code>
                {result.socketPath === undefined ? null : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Socket: <code className="font-mono">{result.socketPath}</code>
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Verify the bridge</CardTitle>
          <CardDescription>How the extension proves the connection end to end.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <div className="flex items-start gap-2">
            <Plug aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>Open the extension popup and wait for the status badge to read Connected.</p>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>
              The host authenticates with a per-user token stored with owner-only permissions. A
              mismatched extension ID produces a manifest error instead of a silent disconnect.
            </p>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
}
