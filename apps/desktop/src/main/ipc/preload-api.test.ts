import { IPC_ERROR_PREFIX, serializeIpcError } from '@product-intelligence/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createApi, type IpcRendererLike } from '../../preload/api';

type Listener = (event: unknown, ...args: unknown[]) => void;

function fakeRenderer(overrides: Partial<IpcRendererLike> = {}): IpcRendererLike {
  return {
    invoke: vi.fn(async () => undefined),
    on: vi.fn(),
    removeListener: vi.fn(),
    ...overrides,
  };
}

describe('preload api surface', () => {
  it('exposes only invoke, on, app and extension helpers', () => {
    const api = createApi(fakeRenderer());

    expect(Object.keys(api).sort()).toEqual(['app', 'extension', 'invoke', 'on']);
    expect(Object.keys(api.app)).toEqual(['getInfo']);
    expect(Object.keys(api.extension).sort()).toEqual([
      'getStatus',
      'installNativeHost',
      'setExtensionId',
      'uninstallNativeHost',
    ]);
    expect(api).not.toHaveProperty('ipcRenderer');
    expect(api).not.toHaveProperty('require');
    expect(api).not.toHaveProperty('process');
  });

  it('unsubscribes the exact wrapped listener it registered', () => {
    const listeners = new Map<string, Listener>();
    const on = vi.fn((channel: string, listener: Listener) => {
      listeners.set(channel, listener);
    });
    const removeListener = vi.fn((channel: string, listener: Listener) => {
      expect(listeners.get(channel)).toBe(listener);
      listeners.delete(channel);
    });
    const api = createApi(fakeRenderer({ on, removeListener }));
    const handler = vi.fn();

    const unsubscribe = api.on('research.task.progress', handler);
    const wrapped = listeners.get('research.task.progress');
    expect(wrapped).toBeDefined();

    const payload = { taskId: 'task-1', status: 'running', progress: 0.5 };
    wrapped?.({}, payload);
    expect(handler).toHaveBeenCalledWith(payload);

    unsubscribe();
    expect(removeListener).toHaveBeenCalledWith('research.task.progress', wrapped);
  });

  it('leaves structured errors encoded for the renderer to decode once', async () => {
    const encoded = serializeIpcError({
      code: 'NOT_IMPLEMENTED',
      message: 'research.create is not implemented yet',
      retryable: false,
    });
    const invoke = vi.fn(async () => {
      throw new Error(`Error invoking remote method 'research.create': ${encoded}`);
    });
    const api = createApi(fakeRenderer({ invoke }));

    const error = await api
      .invoke('research.create', { goal: 'wall art', platforms: ['etsy'] })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(IPC_ERROR_PREFIX);
    expect((error as Error).message).toContain(encoded);
  });

  it('delegates native-host helpers to their contract channels', async () => {
    const invoke = vi.fn(async () => ({ installed: true, manifestPath: '/tmp/manifest.json' }));
    const api = createApi(fakeRenderer({ invoke }));

    await api.extension.getStatus();
    await api.extension.installNativeHost({ browser: 'chrome' });
    await api.extension.uninstallNativeHost({ browser: 'chrome' });
    await api.extension.setExtensionId({ extensionId: 'a'.repeat(32) });

    expect(invoke.mock.calls).toEqual([
      ['extension.getStatus', undefined],
      ['extension.installNativeHost', { browser: 'chrome' }],
      ['extension.uninstallNativeHost', { browser: 'chrome' }],
      ['extension.setExtensionId', { extensionId: 'a'.repeat(32) }],
    ]);
  });

  it('delegates app.getInfo to the app.getInfo channel', async () => {
    const invoke = vi.fn(async () => ({
      name: 'Product Intelligence',
      version: '0.1.0',
      isPackaged: false,
      platform: 'darwin',
      userDataPath: '/tmp/pi',
    }));
    const api = createApi(fakeRenderer({ invoke }));

    await expect(api.app.getInfo()).resolves.toMatchObject({ version: '0.1.0' });
    expect(invoke).toHaveBeenCalledWith('app.getInfo', undefined);
  });
});
