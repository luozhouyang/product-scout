import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useIpcEvent } from './use-ipc-event';

const mocks = vi.hoisted(() => ({
  subscribeIpcEvent: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock('../lib/ipc', () => ({
  invokeIpc: vi.fn(),
  subscribeIpcEvent: mocks.subscribeIpcEvent,
}));

type Listener = (payload: unknown) => void;

describe('useIpcEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.subscribeIpcEvent.mockReturnValue(mocks.unsubscribe);
  });

  it('uses the latest handler without re-subscribing and cleans up on unmount', () => {
    const firstHandler = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ handler }: { handler: (payload: unknown) => void }) =>
        useIpcEvent('research.task.progress', handler),
      { initialProps: { handler: firstHandler } },
    );

    expect(mocks.subscribeIpcEvent).toHaveBeenCalledTimes(1);
    const [event, listener] = mocks.subscribeIpcEvent.mock.calls[0] as [string, Listener];
    expect(event).toBe('research.task.progress');

    const payload = { taskId: 'task-1', status: 'running', progress: 0.4 };
    listener(payload);
    expect(firstHandler).toHaveBeenCalledWith(payload);

    const secondHandler = vi.fn();
    rerender({ handler: secondHandler });
    expect(mocks.subscribeIpcEvent).toHaveBeenCalledTimes(1);

    listener(payload);
    expect(secondHandler).toHaveBeenCalledWith(payload);

    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
