import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';

import { Badge } from '@product-scout/ui/components/badge';
import { Button } from '@product-scout/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-scout/ui/components/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@product-scout/ui/components/tabs';

import { adapterRegistry } from '../../adapters/base/registry';
import { describeConnectionError, describeUiError } from '../../src/errors';
import { useExtensionI18n } from '../../src/i18n';
import { useThemePreference } from '../../src/theme';
import {
  INTERNAL_MESSAGE_TYPE,
  onStateChanged,
  sendInternalRequest,
  type ExtensionState,
} from '../../messaging/internal';

const CONNECTION_LABEL_KEY: Record<ExtensionState['connection'], string> = {
  connected: 'connection.connected',
  connecting: 'connection.connecting',
  pairing: 'connection.pairing',
  'desktop-offline': 'connection.offline',
  unauthorized: 'connection.unauthorized',
  disconnected: 'connection.disconnected',
};

const HINT_KEY: Record<ExtensionState['connection'], string | null> = {
  connected: null,
  connecting: 'options.hintConnecting',
  pairing: 'options.hintPairing',
  'desktop-offline': 'options.hintOffline',
  unauthorized: 'options.hintUnauthorized',
  disconnected: 'options.hintDisconnected',
};

export function App() {
  const {
    t,
    preference: localePreference,
    setPreference: setLocalePreference,
  } = useExtensionI18n();
  const { preference: themePreference, setPreference: setThemePreference } = useThemePreference();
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
          setError(describeUiError(response.error));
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
      setNotice(t('options.reconnectRequested'));
      setError(null);
    } else {
      setError(describeUiError(response.error));
      setNotice(null);
    }
  }

  const hintKey = state === null ? null : HINT_KEY[state.connection];
  // The offline hint already explains the causes; a raw fetch error would only
  // repeat it with less useful wording.
  const connectionError =
    state === null || state.connection === 'desktop-offline'
      ? null
      : describeConnectionError(state.connectionError);

  return (
    <main className="mx-auto max-w-2xl bg-background p-6 text-foreground">
      <header className="mb-4">
        <h1 className="text-xl font-semibold">{t('options.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('options.subtitle')}</p>
      </header>

      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Segmented
          label={t('options.appearance')}
          value={themePreference}
          options={[
            { value: 'system', label: t('options.themeSystem') },
            { value: 'light', label: t('options.themeLight') },
            { value: 'dark', label: t('options.themeDark') },
          ]}
          onChange={setThemePreference}
        />
        <Segmented
          label={t('options.language')}
          value={localePreference}
          options={[
            { value: 'system', label: t('options.localeSystem') },
            { value: 'zh-CN', label: t('options.localeZh') },
            { value: 'en', label: t('options.localeEn') },
          ]}
          onChange={setLocalePreference}
        />
      </div>

      <Tabs defaultValue="connection">
        <TabsList>
          <TabsTrigger value="connection">{t('options.tabConnection')}</TabsTrigger>
          <TabsTrigger value="collection">{t('options.tabCollection')}</TabsTrigger>
          <TabsTrigger value="about">{t('options.tabAbout')}</TabsTrigger>
        </TabsList>

        <TabsContent value="connection" className="mt-4 space-y-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span>{t('options.desktop')}</span>
                {state === null ? (
                  <Badge variant="secondary">{t('connection.connecting')}</Badge>
                ) : (
                  <StatusBadge state={state} />
                )}
              </CardTitle>
              <CardDescription>{t('options.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">{t('options.autoPair')}</p>
              {hintKey === null ? null : (
                <p className="text-xs text-muted-foreground">{t(hintKey)}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void reconnect()}>
                  {t('options.reconnect')}
                </Button>
              </div>
              {connectionError === null ? null : (
                <p className="text-xs text-destructive">{connectionError}</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="collection" className="mt-4 space-y-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle>{t('options.platformsTitle')}</CardTitle>
              <CardDescription>{t('options.platformsDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {adapterRegistry.list().map((adapter) => (
                <div
                  key={adapter.platform}
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                >
                  <span className="text-sm font-medium capitalize">{adapter.platform}</span>
                  <Badge variant="secondary">{t('options.platformSupported')}</Badge>
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">{t('options.platformsNote')}</p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="about" className="mt-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle>{t('options.aboutTitle')}</CardTitle>
              <CardDescription>{t('options.aboutDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <div className="flex items-center justify-between">
                <span>{t('options.version')}</span>
                <span className="font-mono">{browser.runtime.getManifest().version}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>{t('options.manifest')}</span>
                <span className="font-mono">MV3</span>
              </div>
              <div className="flex items-center justify-between">
                <span>{t('options.transport')}</span>
                <span className="font-mono">{t('options.localWebSocket')}</span>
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

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}

function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div
        className="inline-flex items-center gap-1 rounded-lg bg-muted p-[3px]"
        role="group"
        aria-label={label}
      >
        {options.map((option) => (
          <Button
            key={option.value}
            size="xs"
            variant={option.value === value ? 'secondary' : 'ghost'}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function StatusBadge({ state }: { state: ExtensionState }) {
  const { t } = useExtensionI18n();
  const label = t(CONNECTION_LABEL_KEY[state.connection]);
  if (state.connection === 'connected') {
    return <Badge>{label}</Badge>;
  }
  const destructive = state.connection === 'desktop-offline' || state.connection === 'unauthorized';
  return <Badge variant={destructive ? 'destructive' : 'secondary'}>{label}</Badge>;
}
