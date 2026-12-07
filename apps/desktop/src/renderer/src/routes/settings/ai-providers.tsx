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
import type {
  AiProvider,
  AiProviderKind,
  AiProviderUpsert,
  AiTestProviderResult,
} from '@product-intelligence/contracts';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useRef, useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { AiProviderForm } from '../../features/settings/ai-provider-form';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';

type FormMode = { kind: 'create' } | { kind: 'edit'; providerId: string };

type TestState =
  | { status: 'running' }
  | { status: 'ok'; latencyMs?: number }
  | { status: 'error'; message: string };

function kindLabel(kind: AiProviderKind): string {
  switch (kind) {
    case 'openai':
      return 'OpenAI';
    case 'anthropic':
      return 'Anthropic';
    case 'openai_compatible':
      return 'OpenAI compatible';
    case 'ollama':
      return 'Ollama';
  }
}

function describeError(error: unknown): string {
  if (isIpcClientError(error)) {
    return error.message === '' ? error.code : error.message;
  }
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'The provider test failed.';
}

/**
 * Defense in depth: the backend already redacts provider errors, but a
 * malformed provider response must never put a key on screen.
 */
function redactSecrets(message: string): string {
  return message
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1***')
    .replace(/([?&](?:api[_-]?key|key|token)=)[^&\s]+/gi, '$1***');
}

function testFailureMessage(result: AiTestProviderResult): string {
  const error = result.error?.trim() ?? '';
  return redactSecrets(error === '' ? 'The provider did not return a response.' : error);
}

function TestResult({ state }: { state: TestState | undefined }) {
  if (state === undefined || state.status === 'running') {
    return null;
  }
  if (state.status === 'ok') {
    return (
      <p className="flex items-center gap-2 text-sm text-foreground">
        <CircleCheck aria-hidden="true" className="size-4 text-primary" />
        {state.latencyMs === undefined ? 'Connected' : `Connected in ${state.latencyMs} ms`}
      </p>
    );
  }
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>Connection failed</AlertTitle>
      <AlertDescription>{state.message}</AlertDescription>
    </Alert>
  );
}

function ProviderCard({
  provider,
  testState,
  onEdit,
  onTest,
}: {
  provider: AiProvider;
  testState: TestState | undefined;
  onEdit: () => void;
  onTest: () => void;
}) {
  const testing = testState?.status === 'running';

  return (
    <Card size="sm">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{provider.name}</CardTitle>
          <Badge variant="outline">{kindLabel(provider.kind)}</Badge>
          <Badge variant={provider.enabled ? 'default' : 'secondary'}>
            {provider.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
          <Badge variant={provider.hasApiKey ? 'default' : 'secondary'}>
            {provider.hasApiKey ? '已配置' : '未配置'}
          </Badge>
        </div>
        <CardDescription>
          Model: <code className="font-mono text-xs text-foreground">{provider.model}</code>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Base URL:{' '}
          {provider.baseUrl === undefined ? (
            'provider default'
          ) : (
            <code className="break-all font-mono text-xs text-foreground">{provider.baseUrl}</code>
          )}
        </p>
        <TestResult state={testState} />
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline" size="sm" aria-label={`Edit ${provider.name}`} onClick={onEdit}>
          Edit
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Test connection for ${provider.name}`}
          disabled={testing}
          onClick={onTest}
        >
          {testing ? 'Testing…' : 'Test connection'}
        </Button>
      </CardFooter>
    </Card>
  );
}

export function AiProvidersSettingsPage() {
  const { data, error, isLoading, refetch } = useIpcQuery('ai.listProviders');
  const [formMode, setFormMode] = useState<FormMode | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [testStates, setTestStates] = useState<Record<string, TestState>>({});
  /** Per-provider test run counter; bumping it discards in-flight results. */
  const testSequences = useRef<Record<string, number>>({});

  const providers = data ?? [];
  const editingProvider =
    formMode?.kind === 'edit'
      ? providers.find((provider) => provider.id === formMode.providerId)
      : undefined;

  const closeForm = (): void => {
    setFormMode(undefined);
  };

  const clearTestState = (providerId: string): void => {
    testSequences.current[providerId] = (testSequences.current[providerId] ?? 0) + 1;
    setTestStates((previous) => {
      if (!(providerId in previous)) {
        return previous;
      }
      const next = { ...previous };
      delete next[providerId];
      return next;
    });
  };

  const handleSave = async (input: AiProviderUpsert): Promise<void> => {
    setSaving(true);
    setNotice(undefined);
    try {
      const saved = await invokeIpc('ai.saveProvider', input);
      // The saved configuration invalidates any result from an earlier test.
      clearTestState(saved.id);
      setFormMode(undefined);
      setNotice(`${saved.name} saved.`);
      try {
        await refetch();
      } catch {
        // The provider is already persisted; the query reports list errors itself.
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (provider: AiProvider): Promise<void> => {
    const sequence = (testSequences.current[provider.id] ?? 0) + 1;
    testSequences.current[provider.id] = sequence;
    setTestStates((previous) => ({ ...previous, [provider.id]: { status: 'running' } }));
    try {
      const result = await invokeIpc('ai.testProvider', { providerId: provider.id });
      if (testSequences.current[provider.id] !== sequence) {
        return;
      }
      setTestStates((previous) => ({
        ...previous,
        [provider.id]: result.ok
          ? {
              status: 'ok',
              ...(result.latencyMs === undefined ? {} : { latencyMs: result.latencyMs }),
            }
          : { status: 'error', message: testFailureMessage(result) },
      }));
    } catch (caught) {
      if (testSequences.current[provider.id] !== sequence) {
        return;
      }
      setTestStates((previous) => ({
        ...previous,
        [provider.id]: { status: 'error', message: redactSecrets(describeError(caught)) },
      }));
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="AI Providers"
        description="Configure the models used for analysis, scoring and report generation. Keys are encrypted locally and never shown in this workspace."
        actions={
          <Button
            size="sm"
            disabled={saving}
            onClick={() => {
              setNotice(undefined);
              setFormMode({ kind: 'create' });
            }}
          >
            Add provider
          </Button>
        }
      />

      {notice === undefined ? null : (
        <Alert>
          <CircleCheck />
          <AlertTitle>Provider saved</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      {formMode === undefined ? null : (
        <AiProviderForm
          key={formMode.kind === 'edit' ? formMode.providerId : 'new-provider'}
          {...(editingProvider === undefined ? {} : { provider: editingProvider })}
          submitting={saving}
          onSave={handleSave}
          onCancel={closeForm}
        />
      )}

      {error !== null && error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>AI providers unavailable</AlertTitle>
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
      ) : data !== undefined && providers.length === 0 ? (
        <EmptyState
          title="No AI providers configured"
          description="Add a provider to enable analysis, scoring and report generation."
          action={
            <Button
              size="sm"
              disabled={saving}
              onClick={() => {
                setNotice(undefined);
                setFormMode({ kind: 'create' });
              }}
            >
              Add your first provider
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {providers.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              testState={testStates[provider.id]}
              onEdit={() => {
                setNotice(undefined);
                setFormMode({ kind: 'edit', providerId: provider.id });
              }}
              onTest={() => {
                void handleTest(provider);
              }}
            />
          ))}
        </div>
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>Data sharing</CardTitle>
          <CardDescription>
            Telemetry preferences for provider requests are not part of this build.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            Not available yet. The current IPC contract does not expose data-sharing preferences, so
            these controls are disabled and nothing is stored or sent.
          </p>
          <fieldset disabled className="flex flex-col gap-2 opacity-60">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 rounded border-input" />
              Share anonymized usage metrics
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 rounded border-input" />
              Share provider diagnostics with the maintainers
            </label>
          </fieldset>
        </CardContent>
      </Card>
    </PageShell>
  );
}
