import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AiProvider } from '@product-intelligence/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiProvidersSettingsPage } from './ai-providers';

const { useIpcQueryMock, invokeIpcMock } = vi.hoisted(() => ({
  useIpcQueryMock: vi.fn(),
  invokeIpcMock: vi.fn(),
}));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../../lib/ipc', () => ({
  invokeIpc: (...args: unknown[]) => invokeIpcMock(...args),
  isIpcClientError: (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value,
}));

const OPENAI: AiProvider = {
  id: 'p1',
  name: 'OpenAI',
  kind: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  enabled: true,
  hasApiKey: true,
};

const OLLAMA: AiProvider = {
  id: 'p2',
  name: 'Ollama',
  kind: 'ollama',
  model: 'llama3.2',
  enabled: false,
  hasApiKey: false,
};

function mockQuery(
  data: unknown,
  options: { error?: Error; isLoading?: boolean } = {},
): ReturnType<typeof vi.fn> {
  const refetch = vi.fn().mockResolvedValue(undefined);
  useIpcQueryMock.mockReturnValue({
    data,
    isLoading: options.isLoading ?? false,
    error: options.error ?? null,
    refetch,
  });
  return refetch;
}

beforeEach(() => {
  useIpcQueryMock.mockReset();
  invokeIpcMock.mockReset();
});

describe('AiProvidersSettingsPage', () => {
  it('lists providers with kind, model, base URL, enabled state and key badge', () => {
    mockQuery([{ ...OPENAI, apiKey: 'sk-live-should-never-render' }, OLLAMA]);

    render(<AiProvidersSettingsPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('ai.listProviders');
    expect(
      screen.getByText('OpenAI', { selector: '[data-slot="card-title"]' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Ollama', { selector: '[data-slot="card-title"]' }),
    ).toBeInTheDocument();
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument();
    expect(screen.getByText('llama3.2')).toBeInTheDocument();
    expect(screen.getByText('已配置')).toBeInTheDocument();
    expect(screen.getByText('未配置')).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByText('https://api.openai.com/v1')).toBeInTheDocument();
    expect(screen.getByText(/provider default/)).toBeInTheDocument();
    expect(screen.queryByText(/sk-live-should-never-render/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('sk-live-should-never-render');
  });

  it('shows a loading skeleton while providers load', () => {
    mockQuery(undefined, { isLoading: true });

    render(<AiProvidersSettingsPage />);

    expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(screen.queryByText('No AI providers configured')).not.toBeInTheDocument();
  });

  it('shows an empty state when no provider is configured', () => {
    mockQuery([]);

    render(<AiProvidersSettingsPage />);

    expect(screen.getByText('No AI providers configured')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add your first provider' })).toBeInTheDocument();
  });

  it('shows the list error and retries', async () => {
    const refetch = mockQuery(undefined, {
      error: new Error('Unable to read AI provider settings'),
    });

    render(<AiProvidersSettingsPage />);

    expect(await screen.findByText('AI providers unavailable')).toBeInTheDocument();
    expect(screen.getByText('Unable to read AI provider settings')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('creates a provider, refreshes the list and never renders the key', async () => {
    const refetch = mockQuery([]);
    invokeIpcMock.mockResolvedValue({ ...OPENAI, name: 'My OpenAI' });

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Add provider' }));
    await userEvent.type(screen.getByLabelText('Name'), 'My OpenAI');
    await userEvent.type(screen.getByLabelText('Model'), 'gpt-4o-mini');
    await userEvent.type(screen.getByLabelText('API key'), 'sk-test-secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('ai.saveProvider', {
        name: 'My OpenAI',
        kind: 'openai',
        model: 'gpt-4o-mini',
        apiKey: 'sk-test-secret',
        enabled: true,
      }),
    );
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('My OpenAI saved.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.queryByText(/sk-test-secret/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('sk-test-secret');
  });

  it('edits a provider and omits a blank key so the stored secret is preserved', async () => {
    mockQuery([OPENAI]);
    invokeIpcMock.mockResolvedValue({ ...OPENAI, model: 'gpt-4o' });

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit OpenAI' }));
    expect(screen.getByText(/Leave this blank to keep it/)).toBeInTheDocument();
    expect(screen.getByText(/Current base URL:/)).toBeInTheDocument();
    expect(screen.getByText(/cannot be cleared from this form/)).toBeInTheDocument();

    const model = screen.getByLabelText('Model');
    await userEvent.clear(model);
    await userEvent.type(model, 'gpt-4o');
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('ai.saveProvider', {
        id: 'p1',
        name: 'OpenAI',
        kind: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o',
        enabled: true,
      }),
    );
    expect(invokeIpcMock.mock.calls[0]?.[1]).not.toHaveProperty('apiKey');
  });

  it('clears a previous connection result after the provider is saved', async () => {
    mockQuery([OPENAI]);
    invokeIpcMock.mockImplementation((channel: unknown) =>
      channel === 'ai.testProvider'
        ? Promise.resolve({ ok: true, latencyMs: 42 })
        : Promise.resolve({ ...OPENAI, model: 'gpt-4o' }),
    );

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Test connection for OpenAI' }));
    expect(await screen.findByText('Connected in 42 ms')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Edit OpenAI' }));
    const model = screen.getByLabelText('Model');
    await userEvent.clear(model);
    await userEvent.type(model, 'gpt-4o');
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    expect(await screen.findByText('OpenAI saved.')).toBeInTheDocument();
    expect(screen.queryByText('Connected in 42 ms')).not.toBeInTheDocument();
  });

  it('ignores a test result that arrives after the provider was saved', async () => {
    mockQuery([OPENAI]);
    let resolveTest: (result: unknown) => void = () => undefined;
    const pendingTest = new Promise<unknown>((resolve) => {
      resolveTest = resolve;
    });
    invokeIpcMock.mockImplementation((channel: unknown) =>
      channel === 'ai.testProvider'
        ? pendingTest
        : Promise.resolve({ ...OPENAI, model: 'gpt-4o' }),
    );

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Test connection for OpenAI' }));
    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('ai.testProvider', { providerId: 'p1' }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Edit OpenAI' }));
    const model = screen.getByLabelText('Model');
    await userEvent.clear(model);
    await userEvent.type(model, 'gpt-4o');
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    expect(await screen.findByText('OpenAI saved.')).toBeInTheDocument();

    await act(async () => {
      resolveTest({ ok: true, latencyMs: 42 });
      await pendingTest;
    });

    expect(screen.queryByText('Connected in 42 ms')).not.toBeInTheDocument();
  });

  it('keeps the form open and usable when saving fails', async () => {
    mockQuery([OPENAI]);
    invokeIpcMock.mockRejectedValue({
      code: 'INVALID_INPUT',
      message: 'Invalid AI provider settings',
    });

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit OpenAI' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save provider' }));

    expect(await screen.findByText('Invalid AI provider settings')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('OpenAI');
    expect(screen.queryByText('OpenAI saved.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save provider' })).toBeEnabled();
  });

  it('tests a saved provider and reports latency', async () => {
    mockQuery([OPENAI]);
    invokeIpcMock.mockResolvedValue({ ok: true, latencyMs: 42 });

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Test connection for OpenAI' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('ai.testProvider', { providerId: 'p1' }),
    );
    expect(await screen.findByText('Connected in 42 ms')).toBeInTheDocument();
  });

  it('renders a redacted connection error', async () => {
    mockQuery([OPENAI]);
    invokeIpcMock.mockResolvedValue({
      ok: false,
      latencyMs: 7,
      error: 'Unauthorized for sk-live-abcdef123',
    });

    render(<AiProvidersSettingsPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Test connection for OpenAI' }));

    expect(await screen.findByText('Connection failed')).toBeInTheDocument();
    expect(screen.getByText('Unauthorized for sk-***')).toBeInTheDocument();
    expect(screen.queryByText(/sk-live-abcdef123/)).not.toBeInTheDocument();
  });

  it('renders data-sharing controls as disabled without faking persistence', () => {
    mockQuery([OPENAI]);

    render(<AiProvidersSettingsPage />);

    expect(screen.getByText(/Not available yet/)).toBeInTheDocument();
    expect(screen.getByLabelText('Share anonymized usage metrics')).toBeDisabled();
    expect(screen.getByLabelText('Share provider diagnostics with the maintainers')).toBeDisabled();
  });
});
