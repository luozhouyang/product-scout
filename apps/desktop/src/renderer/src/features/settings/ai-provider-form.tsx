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
import { Input } from '@product-intelligence/ui/components/input';
import { Label } from '@product-intelligence/ui/components/label';
import type { AiProvider, AiProviderKind, AiProviderUpsert } from '@product-intelligence/contracts';
import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { isIpcClientError } from '../../lib/ipc';

const KIND_OPTIONS: readonly { value: AiProviderKind; label: string }[] = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai_compatible', label: 'OpenAI compatible' },
  { value: 'ollama', label: 'Ollama' },
];

function describeError(error: unknown): string {
  if (isIpcClientError(error)) {
    return error.message === '' ? error.code : error.message;
  }
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'Saving the provider failed.';
}

function isValidBaseUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface AiProviderFormProps {
  /** Existing provider when editing; omit to create a new one. */
  provider?: AiProvider;
  /** True while the parent persists the saved provider. */
  submitting?: boolean;
  onSave: (input: AiProviderUpsert) => Promise<void>;
  onCancel?: () => void;
}

/**
 * Create/edit form for a saved AI provider.
 *
 * The API key is write-only: the contract never returns it, the input starts
 * empty and is a password field, and a blank value is omitted from the save so
 * the existing secret is preserved.
 */
export function AiProviderForm({
  provider,
  submitting = false,
  onSave,
  onCancel,
}: AiProviderFormProps) {
  const [name, setName] = useState(provider?.name ?? '');
  const [kind, setKind] = useState<AiProviderKind>(provider?.kind ?? 'openai');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '');
  const [model, setModel] = useState(provider?.model ?? '');
  const [apiKey, setApiKey] = useState('');
  const [enabled, setEnabled] = useState(provider?.enabled ?? true);
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(undefined);

    const trimmedName = name.trim();
    const trimmedModel = model.trim();
    const trimmedBaseUrl = baseUrl.trim();

    if (trimmedName === '') {
      setFormError('Name is required.');
      return;
    }
    if (trimmedModel === '') {
      setFormError('Model is required.');
      return;
    }
    if (trimmedBaseUrl !== '' && !isValidBaseUrl(trimmedBaseUrl)) {
      setFormError('Base URL must be a valid http(s) URL.');
      return;
    }

    const trimmedKey = apiKey.trim();
    const input: AiProviderUpsert = {
      ...(provider === undefined ? {} : { id: provider.id }),
      name: trimmedName,
      kind,
      ...(trimmedBaseUrl === '' ? {} : { baseUrl: trimmedBaseUrl }),
      model: trimmedModel,
      ...(trimmedKey === '' ? {} : { apiKey: trimmedKey }),
      enabled,
    };

    try {
      await onSave(input);
      // Never keep the secret in renderer state once it is persisted.
      setApiKey('');
    } catch (error) {
      setFormError(describeError(error));
    }
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          {provider === undefined ? 'Add an AI provider' : `Edit ${provider.name}`}
        </CardTitle>
        <CardDescription>
          {provider === undefined
            ? 'Connect a model provider. Settings stay on this machine.'
            : 'Update the connection settings. The stored API key is never displayed.'}
        </CardDescription>
      </CardHeader>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-provider-name">Name</Label>
              <Input
                id="ai-provider-name"
                value={name}
                placeholder="e.g. OpenAI production"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setName(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-provider-kind">Kind</Label>
              <select
                id="ai-provider-kind"
                value={kind}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                onChange={(event) => setKind(event.target.value as AiProviderKind)}
              >
                {KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-provider-base-url">Base URL</Label>
              <Input
                id="ai-provider-base-url"
                value={baseUrl}
                placeholder="Optional, e.g. https://api.openai.com/v1"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setBaseUrl(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {provider === undefined ? (
                  'Required for OpenAI-compatible endpoints. Leave blank to use the provider default.'
                ) : provider.baseUrl === undefined || provider.baseUrl === '' ? (
                  'No custom base URL is saved; leave blank to use the provider default. Enter a URL to override it.'
                ) : (
                  <>
                    Current base URL:{' '}
                    <code className="break-all font-mono text-[0.7rem] text-foreground">
                      {provider.baseUrl}
                    </code>
                    . Leave blank to keep it — the stored URL cannot be cleared from this form;
                    enter a new URL to replace it.
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-provider-model">Model</Label>
              <Input
                id="ai-provider-model"
                value={model}
                placeholder="e.g. gpt-4o-mini"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
                onChange={(event) => setModel(event.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="ai-provider-api-key">API key</Label>
              {provider === undefined ? null : (
                <Badge variant={provider.hasApiKey ? 'default' : 'secondary'}>
                  {provider.hasApiKey ? '已配置' : '未配置'}
                </Badge>
              )}
            </div>
            <Input
              id="ai-provider-api-key"
              type="password"
              value={apiKey}
              placeholder={
                provider !== undefined && provider.hasApiKey
                  ? 'Leave blank to keep the stored key'
                  : 'Optional for local providers'
              }
              autoComplete="new-password"
              spellCheck={false}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {provider !== undefined && provider.hasApiKey
                ? 'A key is already stored. Leave this blank to keep it; typing a new key replaces it.'
                : 'The key is encrypted and stored locally. It is never shown again after saving.'}
            </p>
          </div>

          <label
            className="flex items-center gap-2 text-sm font-medium"
            htmlFor="ai-provider-enabled"
          >
            <input
              id="ai-provider-enabled"
              type="checkbox"
              checked={enabled}
              className="size-4 rounded border-input accent-primary"
              onChange={(event) => setEnabled(event.target.checked)}
            />
            Enabled
          </label>

          {formError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Could not save provider</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="mt-4 justify-end gap-2">
          {onCancel === undefined ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting ? 'Saving…' : 'Save provider'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
