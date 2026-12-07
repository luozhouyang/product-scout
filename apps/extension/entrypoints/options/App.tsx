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
import { Input } from '@product-intelligence/ui/components/input';
import { Label } from '@product-intelligence/ui/components/label';
import { Separator } from '@product-intelligence/ui/components/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@product-intelligence/ui/components/tabs';

import { adapterRegistry } from '../../adapters/base/registry';
import {
  INTERNAL_MESSAGE_TYPE,
  onStateChanged,
  sendInternalRequest,
  type ExtensionState,
} from '../../messaging/internal';
import { NATIVE_HOST_TOKEN_STORAGE_KEY } from '../../messaging/native-client';

const HOST_INSTALL_STEPS = [
  'Open the Product Intelligence desktop app.',
  'Go to Settings → Integrations and choose “Install browser host”.',
  'Copy the generated host token into the field above and save.',
  'Restart the browser, then open this page and confirm the status reads Connected.',
];

export function App() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [token, setToken] = useState('');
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

    void browser.storage.local.get(NATIVE_HOST_TOKEN_STORAGE_KEY).then((stored) => {
      if (cancelled) {
        return;
      }
      const value = stored[NATIVE_HOST_TOKEN_STORAGE_KEY];
      if (typeof value === 'string') {
        setToken(value);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function saveToken(): Promise<void> {
    const response = await sendInternalRequest({
      type: INTERNAL_MESSAGE_TYPE,
      action: 'native.token',
      token: token.trim(),
    });
    if (response.ok) {
      setState(response.state);
      setNotice('Native host token saved.');
      setError(null);
    } else {
      setError(response.error);
      setNotice(null);
    }
  }

  async function reconnect(): Promise<void> {
    const response = await sendInternalRequest({
      type: INTERNAL_MESSAGE_TYPE,
      action: 'native.reconnect',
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

  async function copy(text: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} copied.`);
      setError(null);
    } catch {
      setError(`Could not copy ${label}.`);
    }
  }

  return (
    <main className="mx-auto max-w-2xl bg-background p-6 text-foreground">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">Product Intelligence</h1>
        <p className="text-sm text-muted-foreground">Extension settings and native host setup</p>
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
                <span>Native host</span>
                {state === null ? (
                  <Badge variant="secondary">Unknown</Badge>
                ) : (
                  <StatusBadge state={state} />
                )}
              </CardTitle>
              <CardDescription>
                The extension talks to the desktop app through a native messaging host.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="native-token">Host token</Label>
                <Input
                  id="native-token"
                  type="password"
                  autoComplete="off"
                  placeholder="Token from the desktop app"
                  value={token}
                  onChange={(event) => {
                    setToken(event.target.value);
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void saveToken()}>
                  Save token
                </Button>
                <Button size="sm" variant="outline" onClick={() => void reconnect()}>
                  Reconnect
                </Button>
              </div>
              {state?.connectionError === null || state === null ? null : (
                <p className="text-xs text-destructive">{state.connectionError}</p>
              )}
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle>Installing the native host</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
                {HOST_INSTALL_STEPS.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <Separator className="my-4" />
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Extension ID</p>
                  <p className="truncate font-mono text-sm">{state?.extensionId ?? '…'}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={state === null}
                  onClick={() => void copy(state?.extensionId ?? '', 'Extension ID')}
                >
                  Copy
                </Button>
              </div>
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
                  <Badge variant="secondary">Ready</Badge>
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">
                Permissions: tabs, scripting, storage, alarms and native messaging. Page access is
                limited to Etsy and Temu host permissions.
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
                <span>Native host</span>
                <span className="font-mono">com.product_intelligence.host</span>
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

function StatusBadge({ state }: { state: ExtensionState }) {
  if (state.connection === 'connected') {
    return <Badge>Connected</Badge>;
  }
  if (state.connection === 'host-missing') {
    return <Badge variant="destructive">Host not installed</Badge>;
  }
  return <Badge variant="secondary">Disconnected</Badge>;
}
