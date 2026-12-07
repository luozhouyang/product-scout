import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlatformSettings } from './platform-settings';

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

const PLATFORMS = [
  { id: 'etsy', name: 'etsy', displayName: 'Etsy', enabled: true },
  { id: 'temu', name: 'temu', displayName: 'Temu', enabled: false },
];

function mockPlatforms(
  data: unknown,
  options: { isLoading?: boolean; error?: unknown } = {},
): { refetch: ReturnType<typeof vi.fn> } {
  const refetch = vi.fn();
  useIpcQueryMock.mockReturnValue({
    data,
    isLoading: options.isLoading ?? false,
    error: options.error ?? null,
    refetch,
  });
  return { refetch };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  useIpcQueryMock.mockReset();
  invokeIpcMock.mockReset();
});

describe('PlatformSettings', () => {
  it('lists platforms with their enabled status and the documented matrix', () => {
    mockPlatforms(PLATFORMS);

    const { container } = render(<PlatformSettings />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('platforms.list');
    const status = screen.getByRole('region', { name: 'Platform status' });
    expect(within(status).getByText('Etsy')).toBeInTheDocument();
    expect(within(status).getByText('Temu')).toBeInTheDocument();
    expect(within(status).getByText('Enabled')).toBeInTheDocument();
    expect(within(status).getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 enabled')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disable Etsy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enable Temu' })).toBeInTheDocument();
    expect(
      within(status).getByText(/Allowed to be requested by collection and research/),
    ).toBeInTheDocument();
    expect(
      within(status).getByText(/Not requested by collection and research/),
    ).toBeInTheDocument();

    expect(screen.getByText('Connector capability matrix')).toBeInTheDocument();
    expect(screen.getByText('Seller detail')).toBeInTheDocument();
    expect(screen.getByText(/No seller page extraction/)).toBeInTheDocument();
    expect(screen.getAllByText('Not supported').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
  });

  it('enables a platform through IPC and refetches the catalogue', async () => {
    const { refetch } = mockPlatforms(PLATFORMS);
    invokeIpcMock.mockResolvedValue({ ...PLATFORMS[1], enabled: true });

    render(<PlatformSettings />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable Temu' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('platforms.setEnabled', {
        id: 'temu',
        enabled: true,
      }),
    );
    expect(refetch).toHaveBeenCalled();
  });

  it('disables an enabled platform through IPC', async () => {
    mockPlatforms(PLATFORMS);
    invokeIpcMock.mockResolvedValue({ ...PLATFORMS[0], enabled: false });

    render(<PlatformSettings />);
    await userEvent.click(screen.getByRole('button', { name: 'Disable Etsy' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('platforms.setEnabled', {
        id: 'etsy',
        enabled: false,
      }),
    );
  });

  it('shows a loading skeleton while the catalogue is loading', () => {
    mockPlatforms(undefined, { isLoading: true });

    const { container } = render(<PlatformSettings />);

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it('shows an honest empty state when no platforms are configured', () => {
    mockPlatforms([]);

    render(<PlatformSettings />);

    expect(screen.getByText('No platforms configured')).toBeInTheDocument();
    expect(screen.getByText('0 of 0 enabled')).toBeInTheDocument();
  });

  it('surfaces catalogue query errors with a retry', async () => {
    const { refetch } = mockPlatforms(undefined, {
      error: new Error('Platform catalogue is not available yet'),
    });

    render(<PlatformSettings />);

    expect(screen.getByText('Platform catalogue unavailable')).toBeInTheDocument();
    expect(screen.getByText('Platform catalogue is not available yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('surfaces a toggle failure instead of claiming the platform changed', async () => {
    mockPlatforms(PLATFORMS);
    invokeIpcMock.mockRejectedValue({
      code: 'DATABASE_ERROR',
      message: 'Unable to update the platform',
    });

    render(<PlatformSettings />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable Temu' }));

    expect(await screen.findByText('DATABASE_ERROR')).toBeInTheDocument();
    expect(screen.getByText('Unable to update the platform')).toBeInTheDocument();
  });

  it('tracks pending state per platform while two toggles run concurrently', async () => {
    const { refetch } = mockPlatforms(PLATFORMS);
    const etsy = deferred<unknown>();
    const temu = deferred<unknown>();
    invokeIpcMock.mockImplementation((channel: string, payload: { id: string }) => {
      expect(channel).toBe('platforms.setEnabled');
      return payload.id === 'etsy' ? etsy.promise : temu.promise;
    });

    render(<PlatformSettings />);

    await userEvent.click(screen.getByRole('button', { name: 'Disable Etsy' }));
    await userEvent.click(screen.getByRole('button', { name: 'Enable Temu' }));

    // Both rows are pending independently, not just the last one clicked.
    let pendingButtons = screen.getAllByRole('button', { name: 'Updating…' });
    expect(pendingButtons).toHaveLength(2);
    expect(pendingButtons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);

    expect(invokeIpcMock).toHaveBeenCalledWith('platforms.setEnabled', {
      id: 'etsy',
      enabled: false,
    });
    expect(invokeIpcMock).toHaveBeenCalledWith('platforms.setEnabled', {
      id: 'temu',
      enabled: true,
    });

    // Finishing Etsy must not clear Temu's pending state.
    await act(async () => {
      etsy.resolve({});
    });
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Updating…' })).toHaveLength(1),
    );
    expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Disable Etsy' })).toBeEnabled();
    expect(refetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      temu.resolve({});
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Updating…' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Enable Temu' })).toBeEnabled();
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('clears a previous action error when a new toggle starts', async () => {
    mockPlatforms(PLATFORMS);
    invokeIpcMock.mockRejectedValueOnce({
      code: 'DATABASE_ERROR',
      message: 'Unable to update the platform',
    });

    render(<PlatformSettings />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable Temu' }));
    expect(await screen.findByText('DATABASE_ERROR')).toBeInTheDocument();

    const second = deferred<unknown>();
    invokeIpcMock.mockImplementationOnce(() => second.promise);

    await userEvent.click(screen.getByRole('button', { name: 'Disable Etsy' }));

    expect(screen.queryByText('DATABASE_ERROR')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();

    await act(async () => {
      second.resolve({});
    });
  });
});
