import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AiProvider, AiProviderUpsert } from '@product-intelligence/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiProviderForm } from './ai-provider-form';

vi.mock('../../lib/ipc', () => ({
  isIpcClientError: (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value,
}));

const PROVIDER: AiProvider = {
  id: 'p1',
  name: 'OpenAI',
  kind: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  enabled: true,
  hasApiKey: true,
};

const DEFAULT_BASE_URL_PROVIDER: AiProvider = {
  id: 'p2',
  name: 'Ollama',
  kind: 'ollama',
  model: 'llama3.2',
  enabled: true,
  hasApiKey: false,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AiProviderForm', () => {
  it('never renders a leaked key and uses a blank password input when editing', () => {
    const leaked = { ...PROVIDER, apiKey: 'sk-leaked-secret-value' } as AiProvider;

    render(<AiProviderForm provider={leaked} onSave={vi.fn()} />);

    const keyInput = screen.getByLabelText('API key');
    expect(keyInput).toHaveAttribute('type', 'password');
    expect(keyInput).toHaveValue('');
    expect(screen.getByText('已配置')).toBeInTheDocument();
    expect(screen.getByText(/Leave this blank to keep it/)).toBeInTheDocument();
    expect(screen.queryByText(/sk-leaked-secret-value/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('sk-leaked-secret-value');
  });

  it('explains that a blank base URL uses the provider default when creating', () => {
    render(<AiProviderForm onSave={vi.fn()} />);

    expect(screen.getByText(/Leave blank to use the provider default/)).toBeInTheDocument();
    expect(screen.queryByText(/cannot be cleared from this form/)).not.toBeInTheDocument();
  });

  it('shows the current base URL when editing and warns that blank keeps it', () => {
    render(<AiProviderForm provider={PROVIDER} onSave={vi.fn()} />);

    expect(screen.getByText(/Current base URL:/)).toBeInTheDocument();
    expect(screen.getByText('https://api.openai.com/v1')).toBeInTheDocument();
    expect(screen.getByText(/Leave blank to keep it/)).toBeInTheDocument();
    expect(screen.getByText(/cannot be cleared from this form/)).toBeInTheDocument();
    expect(screen.queryByText(/Leave blank to use the provider default/)).not.toBeInTheDocument();
  });

  it('explains that blank keeps the provider default when editing without a base URL', () => {
    render(<AiProviderForm provider={DEFAULT_BASE_URL_PROVIDER} onSave={vi.fn()} />);

    expect(screen.getByText(/No custom base URL is saved/)).toBeInTheDocument();
    expect(screen.getByText(/leave blank to use the provider default/i)).toBeInTheDocument();
    expect(screen.queryByText(/cannot be cleared from this form/)).not.toBeInTheDocument();
  });

  it('omits a cleared base URL when editing so the stored URL is preserved', async () => {
    const onSave = vi.fn<(input: AiProviderUpsert) => Promise<void>>().mockResolvedValue(undefined);

    render(<AiProviderForm provider={PROVIDER} onSave={onSave} />);

    await userEvent.clear(screen.getByLabelText('Base URL'));
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty('baseUrl');
  });

  it('creates a provider, trims fields and clears the key after saving', async () => {
    const onSave = vi.fn<(input: AiProviderUpsert) => Promise<void>>().mockResolvedValue(undefined);

    render(<AiProviderForm onSave={onSave} />);

    await userEvent.type(screen.getByLabelText('Name'), '  OpenAI production  ');
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'anthropic');
    await userEvent.type(screen.getByLabelText('Base URL'), 'https://api.example.com/v1');
    await userEvent.type(screen.getByLabelText('Model'), ' claude-3-5-sonnet ');
    await userEvent.type(screen.getByLabelText('API key'), 'sk-new-secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      name: 'OpenAI production',
      kind: 'anthropic',
      baseUrl: 'https://api.example.com/v1',
      model: 'claude-3-5-sonnet',
      apiKey: 'sk-new-secret',
      enabled: true,
    });
    expect(screen.getByLabelText('API key')).toHaveValue('');
  });

  it('omits a blank key when editing so the stored secret is preserved', async () => {
    const onSave = vi.fn<(input: AiProviderUpsert) => Promise<void>>().mockResolvedValue(undefined);

    render(<AiProviderForm provider={PROVIDER} onSave={onSave} />);

    const model = screen.getByLabelText('Model');
    await userEvent.clear(model);
    await userEvent.type(model, 'gpt-4o');
    await userEvent.click(screen.getByLabelText('Enabled'));
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      id: 'p1',
      name: 'OpenAI',
      kind: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o',
      enabled: false,
    });
    expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty('apiKey');
  });

  it('validates required fields before invoking save', async () => {
    const onSave = vi.fn();

    render(<AiProviderForm onSave={onSave} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('surfaces a save error without closing the form and keeps the typed key for retry', async () => {
    const onSave = vi
      .fn<(input: AiProviderUpsert) => Promise<void>>()
      .mockRejectedValue({ code: 'INVALID_INPUT', message: 'Invalid AI provider settings' });

    render(<AiProviderForm onSave={onSave} />);

    await userEvent.type(screen.getByLabelText('Name'), 'OpenAI');
    await userEvent.type(screen.getByLabelText('Model'), 'gpt-4o-mini');
    await userEvent.type(screen.getByLabelText('API key'), 'sk-retry-secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    expect(await screen.findByText('Invalid AI provider settings')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('OpenAI');
    expect(screen.getByLabelText('API key')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('API key')).toHaveValue('sk-retry-secret');
    expect(document.body.textContent).not.toContain('sk-retry-secret');
    expect(screen.getByRole('button', { name: 'Save provider' })).toBeEnabled();
  });
});
