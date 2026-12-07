import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useIpcQuery } from './use-ipc-query';

const mocks = vi.hoisted(() => ({
  invokeIpc: vi.fn(),
}));

vi.mock('../lib/ipc', () => ({
  invokeIpc: mocks.invokeIpc,
  subscribeIpcEvent: vi.fn(),
}));

const SETTINGS = {
  theme: 'system',
  locale: 'en-US',
  defaultCurrency: 'USD',
  dataRetentionDays: 30,
};

function createClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function createWrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useIpcQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('puts the channel and input in the query key', async () => {
    mocks.invokeIpc.mockResolvedValue(SETTINGS);
    const client = createClient();

    const { result } = renderHook(() => useIpcQuery('settings.update', { theme: 'dark' }), {
      wrapper: createWrapper(client),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.invokeIpc).toHaveBeenCalledWith('settings.update', { theme: 'dark' });
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.queryKey),
    ).toEqual([['ipc', 'settings.update', { theme: 'dark' }]]);
  });

  it('supports the explicit keyed overload', async () => {
    mocks.invokeIpc.mockResolvedValue(SETTINGS);
    const client = createClient();

    const { result } = renderHook(() => useIpcQuery('settings', 'settings.get'), {
      wrapper: createWrapper(client),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.invokeIpc).toHaveBeenCalledWith('settings.get', undefined);
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.queryKey),
    ).toEqual([['settings', 'settings.get', undefined]]);
  });
});
