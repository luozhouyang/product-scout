import type { ResearchService } from '@product-intelligence/core';
import {
  AppSettingsSchema,
  IpcMap,
  PlatformSchema,
  type AppInfo,
  type IpcChannel,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyDashboardSummary, EMPTY_DASHBOARD_SUMMARY } from './handlers/dashboard';
import { createReportsIpcHandlers } from './handlers/reports';
import { createResearchIpcHandlers } from './handlers/research';
import {
  IPC_ERROR_PREFIX,
  createIpcHandler,
  createIpcRouter,
  isTrustedIpcSender,
  registerIpcHandlers,
  type IpcInvokeEvent,
  type IpcRouterOptions,
  type IpcServices,
} from './router';

const RENDERER_ROOT = '/app/out/renderer';
const FILE_EVENT: IpcInvokeEvent = {
  senderFrame: { url: `file://${RENDERER_ROOT}/index.html` },
};
const DEV_ORIGIN = 'http://localhost:5173';
const DEV_EVENT: IpcInvokeEvent = {
  senderFrame: { url: `${DEV_ORIGIN}/dashboard` },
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

function trustedRouter(services: IpcServices = {}, options: IpcRouterOptions = {}) {
  return createIpcRouter(services, { rendererRoot: RENDERER_ROOT, ...options });
}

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
    const router = trustedRouter();
    await expect(
      router.invoke('not.a.channel' as IpcChannel, FILE_EVENT, undefined),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it.each(['toString', '__proto__', 'constructor'])(
    'rejects the prototype-chain channel %s',
    async (channel) => {
      const getInfo = vi.fn(() => APP_INFO);
      const router = trustedRouter({ app: { getInfo } });

      await expect(router.invoke(channel, FILE_EVENT, undefined)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      expect(getInfo).not.toHaveBeenCalled();
    },
  );

  it('rejects an untrusted sender before calling a handler', async () => {
    const getInfo = vi.fn(() => APP_INFO);
    const router = trustedRouter({ app: { getInfo } });

    await expect(router.invoke('app.getInfo', REMOTE_EVENT, undefined)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(getInfo).not.toHaveBeenCalled();
  });

  it('rejects a file sender outside the renderer root', async () => {
    const router = trustedRouter({ app: { getInfo: () => APP_INFO } });
    await expect(
      router.invoke('app.getInfo', { senderFrame: { url: 'file:///etc/passwd' } }, undefined),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('validates input and output on the happy path', async () => {
    const router = trustedRouter({ app: { getInfo: () => APP_INFO } });
    await expect(router.invoke('app.getInfo', FILE_EVENT, undefined)).resolves.toEqual(APP_INFO);
  });

  it('returns NOT_IMPLEMENTED for contract channels without a service', async () => {
    const router = trustedRouter();
    await expect(
      router.invoke('research.create', FILE_EVENT, {
        goal: 'Find wall art niches',
        platforms: ['etsy'],
      }),
    ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('lets research.list be invoked without an input payload', async () => {
    const list = vi.fn(() => []);
    const research = {
      create: vi.fn(),
      list,
      get: vi.fn(),
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(),
    } as unknown as ResearchService;
    const router = trustedRouter({ research: createResearchIpcHandlers(research) });

    await expect(router.invoke('research.list', FILE_EVENT, undefined)).resolves.toEqual([]);
    expect(list).toHaveBeenCalledWith({});
  });

  it('returns an honest empty dashboard summary when aggregation is unavailable', async () => {
    const router = trustedRouter();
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
    const router = trustedRouter({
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

describe('isTrustedIpcSender', () => {
  it('scopes file URLs to the configured renderer root', () => {
    expect(isTrustedIpcSender(FILE_EVENT, { rendererRoot: RENDERER_ROOT })).toBe(true);
    expect(
      isTrustedIpcSender(
        { senderFrame: { url: 'file:///etc/passwd' } },
        {
          rendererRoot: RENDERER_ROOT,
        },
      ),
    ).toBe(false);
    expect(
      isTrustedIpcSender(
        { senderFrame: { url: `file://${RENDERER_ROOT}/../secrets.html` } },
        { rendererRoot: RENDERER_ROOT },
      ),
    ).toBe(false);
    expect(isTrustedIpcSender(FILE_EVENT)).toBe(false);
  });

  it('requires the configured dev origin and exact port', () => {
    const policy = { allowedOrigins: [DEV_ORIGIN] };
    expect(isTrustedIpcSender(DEV_EVENT, policy)).toBe(true);
    expect(isTrustedIpcSender({ senderFrame: { url: 'http://localhost:9999/' } }, policy)).toBe(
      false,
    );
    expect(isTrustedIpcSender(DEV_EVENT)).toBe(false);
    expect(isTrustedIpcSender({ senderFrame: { url: 'http://127.0.0.1:5173/' } }, policy)).toBe(
      false,
    );
  });
});

describe('dashboard empty summary', () => {
  it('is deeply frozen and returns a mutable copy', () => {
    expect(Object.isFrozen(EMPTY_DASHBOARD_SUMMARY)).toBe(true);
    expect(Object.isFrozen(EMPTY_DASHBOARD_SUMMARY.counts)).toBe(true);
    expect(Object.isFrozen(EMPTY_DASHBOARD_SUMMARY.warnings)).toBe(true);

    const first = createEmptyDashboardSummary();
    first.counts.platforms = 99;
    first.recentTasks.push({} as never);
    first.warnings.push('mutated');

    const second = createEmptyDashboardSummary();
    expect(second.counts.platforms).toBe(0);
    expect(second.recentTasks).toEqual([]);
    expect(second.warnings).toEqual(['Dashboard aggregation is not available yet.']);
  });
});

describe('registerIpcHandlers', () => {
  it('registers exactly the known IpcMap channels', () => {
    const ipcMain = fakeIpcMain();
    registerIpcHandlers(ipcMain, {}, { rendererRoot: RENDERER_ROOT });

    expect([...ipcMain.handlers.keys()].sort()).toEqual(
      (Object.keys(IpcMap) as IpcChannel[]).sort(),
    );
    expect(ipcMain.handlers.has('not.a.channel')).toBe(false);
  });

  it('invokes handlers through the registered ipcMain callbacks', async () => {
    const ipcMain = fakeIpcMain();
    registerIpcHandlers(
      ipcMain,
      { app: { getInfo: () => APP_INFO } },
      { rendererRoot: RENDERER_ROOT },
    );

    await expect(ipcMain.invoke('app.getInfo', FILE_EVENT, undefined)).resolves.toEqual(APP_INFO);
    await expect(
      ipcMain.invoke('research.create', FILE_EVENT, {
        goal: 'Find wall art niches',
        platforms: ['etsy'],
      }),
    ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });

  it('registers and invokes research.rerunStep through ipcMain', async () => {
    const rerunStep = vi.fn(() => ({
      id: 'step-1',
      taskId: 'task-1',
      name: 'collect_marketplace:etsy',
      status: 'pending' as const,
      retryCount: 1,
    }));
    const research = {
      create: vi.fn(),
      list: vi.fn(() => []),
      get: vi.fn(),
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(),
      rerunStep,
    } as unknown as ResearchService;

    const ipcMain = fakeIpcMain();
    registerIpcHandlers(
      ipcMain,
      { research: createResearchIpcHandlers(research) },
      { rendererRoot: RENDERER_ROOT },
    );

    await expect(
      ipcMain.invoke('research.rerunStep', FILE_EVENT, {
        taskId: 'task-1',
        stepId: 'step-1',
      }),
    ).resolves.toMatchObject({ id: 'step-1', status: 'pending' });
    expect(rerunStep).toHaveBeenCalledWith('task-1', 'step-1');
  });

  it('registers reports.export with validation and structured errors', async () => {
    const reports = createReportsIpcHandlers({
      research: { findReport: () => undefined },
      appPaths: { reports: '/tmp/product-intelligence-reports' },
    });

    const ipcMain = fakeIpcMain();
    registerIpcHandlers(ipcMain, { reports }, { rendererRoot: RENDERER_ROOT });

    await expect(
      ipcMain.invoke('reports.export', FILE_EVENT, { nonsense: true }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await expect(
      ipcMain.invoke('reports.export', FILE_EVENT, { reportId: 'report-1', format: 'markdown' }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      context: { reason: 'not_found', reportId: 'report-1' },
    });
  });

  it('is idempotent and replaces the previous handlers', async () => {
    const ipcMain = fakeIpcMain();
    const first = { app: { getInfo: () => APP_INFO } };
    const second = {
      app: {
        getInfo: () => ({ ...APP_INFO, version: '0.2.0' }),
      },
    };

    registerIpcHandlers(ipcMain, first, { rendererRoot: RENDERER_ROOT });
    expect(() =>
      registerIpcHandlers(ipcMain, second, { rendererRoot: RENDERER_ROOT }),
    ).not.toThrow();

    expect(ipcMain.handlers.size).toBe(Object.keys(IpcMap).length);
    await expect(ipcMain.invoke('app.getInfo', FILE_EVENT, undefined)).resolves.toMatchObject({
      version: '0.2.0',
    });
  });
});
