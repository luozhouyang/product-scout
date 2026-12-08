import { describe, expect, it, vi } from 'vitest';

import { acquireSingleInstanceLock, type SingleInstanceApp } from './single-instance';

function makeApp(acquired: boolean): {
  app: SingleInstanceApp;
  quit: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  secondInstance: () => void;
} {
  const quit = vi.fn();
  const listeners: Array<() => void> = [];
  const on = vi.fn((_event: 'second-instance', listener: () => void) => {
    listeners.push(listener);
  });
  const app: SingleInstanceApp = {
    requestSingleInstanceLock: () => acquired,
    quit,
    on,
  };
  return {
    app,
    quit,
    on,
    secondInstance: () => {
      for (const listener of listeners) listener();
    },
  };
}

describe('acquireSingleInstanceLock', () => {
  it('quits without listening when the lock is already held', () => {
    const { app, quit, on, secondInstance } = makeApp(false);
    const focus = vi.fn();

    expect(acquireSingleInstanceLock({ app, focusExistingWindow: focus })).toBe(false);
    expect(quit).toHaveBeenCalledTimes(1);
    expect(on).not.toHaveBeenCalled();

    secondInstance();
    expect(focus).not.toHaveBeenCalled();
  });

  it('registers a second-instance handler that reveals the existing window', () => {
    const { app, quit, secondInstance } = makeApp(true);
    const focus = vi.fn();

    expect(acquireSingleInstanceLock({ app, focusExistingWindow: focus })).toBe(true);
    expect(quit).not.toHaveBeenCalled();

    secondInstance();
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
