/**
 * Minimal slice of Electron's `app` needed to enforce a single running
 * instance. Kept structural so it can be unit-tested without Electron.
 */
export interface SingleInstanceApp {
  requestSingleInstanceLock(): boolean;
  quit(): void;
  on(event: 'second-instance', listener: () => void): void;
}

export interface AcquireSingleInstanceOptions {
  app: SingleInstanceApp;
  /** Focus/restore the window owned by the already-running instance. */
  focusExistingWindow: () => void;
}

/**
 * Ensures only one process owns the loopback channel port.
 *
 * Returns `false` when another instance already holds the lock; the caller must
 * stop bootstrapping in that case. A second launch quits immediately and asks
 * the running instance to reveal its window instead of failing to bind the
 * channel port and silently running with a dead channel.
 */
export function acquireSingleInstanceLock(options: AcquireSingleInstanceOptions): boolean {
  if (!options.app.requestSingleInstanceLock()) {
    options.app.quit();
    return false;
  }
  options.app.on('second-instance', () => {
    options.focusExistingWindow();
  });
  return true;
}
