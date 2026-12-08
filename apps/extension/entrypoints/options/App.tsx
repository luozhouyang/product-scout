import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';

import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@product-intelligence/ui/components/tabs';

import { adapterRegistry } from '../../adapters/base/registry';
import {
  INTERNAL_MESSAGE_TYPE,
  onStateChanged,
  sendInternalRequest,
  type ExtensionState,
} from '../../messaging/internal';

export function App() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onStateChanged((next) => {
      setState(next);
    });

    void sendInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action: 'state.request' }).then(
      (response) => {
        if (cancelled) {
          return;
        }
        if (response.ok) {
          setState(response.state);
        } else {
          setError(response.error);
        }
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function reconnect(): Promise<void> {
    const response = await sendInternalRequest({
      type: INTERNAL_MESSAGE_TYPE,
      action: 'channel.reconnect',
    });
    if (response.ok) {
      setState(response.state);
      setNotice('Reconnect requested.');
      setError(null);
    } else {
      setError(response.error);
      setNotice(null);
    }
  }

  return (
    <main className="mx-auto max-w-2xl bg-background p-6 text-foreground">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">Product Intelligence</h1>
        <p className="text-sm text-muted-foreground">Extension settings</p>
      </header>

      <Tabs defaultValue="connection">
        <TabsList>
          <TabsTrigger value="connection">Connection</TabsTrigger>
          <TabsTrigger value="collection">Data Collection</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
        </TabsList>

        <TabsContent value="connection" className="mt-4 space-y-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span>Desktop app</span>
                {state === null ? (
                  <Badge variant="secondary">Unknown</Badge>
                ) : (
                  <StatusBadge state={state} />
                )}
              </CardTitle>
              <CardDescription>
                The extension connects to the Product Intelligence desktop app over a local
                WebSocket.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                The extension pairs with the desktop app automatically. No token needs to be
                configured by hand.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void reconnect()}>
                  Reconnect
                </Button>
              </div>
              {state?.connectionError === null || state === null ? null : (
                <p className="text-xs text-destructive">{state.connectionError}</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="collection" className="mt-4 space-y-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Supported platforms</CardTitle>
              <CardDescription>
                Collection runs one browser task at a time. Additional tasks stay queued in the
                extension database.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {adapterRegistry.list().map((adapter) => (
                <div
                  key={adapter.platform}
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                >
                  <span className="text-sm font-medium capitalize">{adapter.platform}</span>
                  <Badge variant="secondary">Detection only</Badge>
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">
                Page detection is available now; extraction arrives with the platform adapter work
                (Tasks 2.1/2.2). Permissions: tabs, scripting, storage and alarms.
                Page access is limited to Etsy and Temu host permissions.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="about" className="mt-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle>About this extension</CardTitle>
              <CardDescription>
                Product Intelligence Collector — a Manifest V3 shell for browser-assisted product
                research.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <div className="flex items-center justify-between">
                <span>Version</span>
                <span className="font-mono">{browser.runtime.getManifest().version}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Manifest</span>
                <span className="font-mono">MV3</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Transport</span>
                <span className="font-mono">Local WebSocket</span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {notice === null ? null : (
        <p className="mt-4 text-xs text-muted-foreground" role="status">
          {notice}
        </p>
      )}
      {error === null ? null : (
        <p className="mt-4 rounded-md bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </main>
  );
}

const CONNECTION_LABELS: Record<ExtensionState['connection'], string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  pairing: 'Waiting for desktop approval',
  'desktop-offline': 'Desktop app not running',
  unauthorized: 'Authorization required',
  disconnected: 'Disconnected',
};

function StatusBadge({ state }: { state: ExtensionState }) {
  const label = CONNECTION_LABELS[state.connection];
  if (state.connection === 'connected') {
    return <Badge>{label}</Badge>;
  }
  const destructive =
    state.connection === 'desktop-offline' || state.connection === 'unauthorized';
  return <Badge variant={destructive ? 'destructive' : 'secondary'}>{label}</Badge>;
}
