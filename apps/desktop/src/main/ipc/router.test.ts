import {
  AppSettingsSchema,
  IpcMap,
  PlatformSchema,
  type AppInfo,
  type IpcChannel,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  IPC_ERROR_PREFIX,
  createIpcHandler,
  createIpcRouter,
  registerIpcHandlers,
  type IpcInvokeEvent,
} from './router';

const FILE_EVENT: IpcInvokeEvent = {
  senderFrame: { url: 'file:///app/out/renderer/index.html' },
};

const REMOTE_EVENT: IpcInvokeEvent = {
  senderFrame: { url: 'https://evil.example/dashboard' },
};

const APP_INFO: AppInfo = {
  name: 'Product Intelligence',
  version: '0.1.0',
  isPackaged: false,
  platform: 'darwin',
  userDataPath: '/tmp/product-intelligence',
};

function transportPayload(error: unknown): Record<string, unknown> {
  const message = error instanceof Error ? error.message : String(error);
  const index = message.indexOf(IPC_ERROR_PREFIX);
  expect(index).toBeGreaterThanOrEqual(0);
  return JSON.parse(message.slice(index + IPC_ERROR_PREFIX.length)) as Record<string, unknown>;
}

function fakeIpcMain() {
  const handlers = new Map<string, (event: IpcInvokeEvent, input: unknown) => unknown>();
  return {
    handlers,
    handle(channel: string, listener: (event: IpcInvokeEvent, input: unknown) => unknown): void {
      if (handlers.has(channel)) {
        throw new Error(`Duplicate handler for ${channel}`);
      }
      handlers.set(channel, listener);
    },
    removeHandler(channel: string): void {
      handlers.delete(channel);
    },
    invoke(channel: string, event: IpcInvokeEvent, input: unknown): Promise<unknown> {
      const handler = handlers.get(channel);
      if (!handler) {
        throw new Error(`No handler registered for ${channel}`);
      }
      return Promise.resolve(handler(event, input));
    },
  };
}

describe('createIpcHandler', () => {
  it('rejects invalid input before calling the service', async () => {
    const service = vi.fn();
    const handler = createIpcHandler({
      input: {
        parse: () => {
          throw new Error('bad input');
        },
      } as never,
      handler: service,
    });

    await expect(handler({} as never)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(service).not.toHaveBeenCalled();
  });

  it('wraps service errors as AppError without leaking stack', async () => {
    const handler = createIpcHandler({
      input: { parse: (value: unknown) => value } as never,
      handler: async () => {
        throw new Error('database exploded');
      },
    });

    const error = await handler({} as never).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(transportPayload(error)).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      retryable: false,
    });
    expect(error).not.toHaveProperty('stack', expect.stringContaining('database exploded'));
  });

  it('preserves an AppError code, retryability and context', async () => {
    const handler = createIpcHandler({
      input: { parse: (value: unknown) => value } as never,
      handler: async () => {
        throw new AppError('DATABASE_ERROR', 'database is locked', {
          retryable: true,
          context: { table: 'platforms' },
        });
      },
    });

    const error = await handler({} as never).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'DATABASE_ERROR', retryable: true });
    expect(transportPayload(error)).toEqual({
      code: 'DATABASE_ERROR',
      message: 'database is locked',
      retryable: true,
      context: { table: 'platforms' },
    });
  });

  it('rejects an invalid handler output instead of trusting it', async () => {
    const handler = createIpcHandler({
      input: { parse: (value: unknown) => value } as never,
      output: AppSettingsSchema,
      handler: async () => ({ theme: 'neon' }) as never,
    });

    await expect(handler({} as never)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('normalizes a Zod input failure to INVALID_INPUT', async () => {
    const handler = createIpcHandler({
      input: AppSettingsSchema,
      handler: async (input) => input,
    });

    await expect(handler({} as never, { theme: 'neon' } as never)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });
});

describe('createIpcRouter', () => {
  it('rejects an unknown channel without dispatching', async () => {
    const router = createIpcRouter({});
    await expect(
      router.invoke('not.a.channel' as IpcChannel, FILE_EVENT, undefined),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('rejects an untrusted sender before calling a handler', async () => {
    const getInfo = vi.fn(() => APP_INFO);
    const router = createIpcRouter({ app: { getInfo } });

    await expect(router.invoke('app.getInfo', REMOTE_EVENT, undefined)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(getInfo).not.toHaveBeenCalled();
  });

  it('validates input and output on the happy path', async () => {
    const router = createIpcRouter({ app: { getInfo: () => APP_INFO } });
    await expect(router.invoke('app.getInfo', FILE_EVENT, undefined)).resolves.toEqual(APP_INFO);
  });

  it('returns NOT_IMPLEMENTED for contract channels without a service', async () => {
    const router = createIpcRouter({});
    await expect(
      router.invoke('research.create', FILE_EVENT, {
        goal: 'Find wall art niches',
        platforms: ['etsy'],
      }),
    ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('returns an honest empty dashboard summary when aggregation is unavailable', async () => {
    const router = createIpcRouter({});
    const summary = await router.invoke('dashboard.getSummary', FILE_EVENT, undefined);

    expect(summary).toMatchObject({
      available: false,
      recentTasks: [],
      topOpportunities: [],
    });
    expect((summary as { warnings: string[] }).warnings.length).toBeGreaterThan(0);
  });

  it('delegates settings and platform calls to injected services', async () => {
    const settings = {
      theme: 'system' as const,
      locale: 'en-US',
      defaultCurrency: 'USD',
      dataRetentionDays: 30,
    };
    const platform = {
      id: 'etsy',
      name: 'etsy',
      displayName: 'Etsy',
      enabled: true,
    };
    const updateSettings = vi.fn(() => ({ ...settings, theme: 'dark' as const }));
    const setEnabled = vi.fn(() => ({ ...platform, enabled: false }));
    const router = createIpcRouter({
      settings: {
        get: () => settings,
        update: updateSettings,
      },
      platforms: {
        list: () => [platform],
        setEnabled,
      },
    });

    await expect(router.invoke('settings.update', FILE_EVENT, { theme: 'dark' })).resolves.toEqual(
      expect.objectContaining({ theme: 'dark' }),
    );
    expect(updateSettings).toHaveBeenCalledWith({ theme: 'dark' });

    await expect(
      router.invoke('platforms.setEnabled', FILE_EVENT, { id: 'etsy', enabled: false }),
    ).resolves.toEqual({ ...platform, enabled: false });
    expect(PlatformSchema.parse(platform)).toEqual(platform);
    expect(setEnabled).toHaveBeenCalledWith('etsy', false);
  });
});

describe('registerIpcHandlers', () => {
  it('registers exactly the known IpcMap channels', () => {
    const ipcMain = fakeIpcMain();
    registerIpcHandlers(ipcMain, {});

    expect([...ipcMain.handlers.keys()].sort()).toEqual(
      (Object.keys(IpcMap) as IpcChannel[]).sort(),
    );
    expect(ipcMain.handlers.has('not.a.channel')).toBe(false);
  });

  it('invokes handlers through the registered ipcMain callbacks', async () => {
    const ipcMain = fakeIpcMain();
    registerIpcHandlers(ipcMain, { app: { getInfo: () => APP_INFO } });

    await expect(ipcMain.invoke('app.getInfo', FILE_EVENT, undefined)).resolves.toEqual(APP_INFO);
    await expect(
      ipcMain.invoke('research.create', FILE_EVENT, {
        goal: 'Find wall art niches',
        platforms: ['etsy'],
      }),
    ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });
});
