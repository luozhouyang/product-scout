import { MessageEnvelopeSchema, type MessageEnvelope } from '@product-intelligence/contracts';
import { browser } from 'wxt/browser';

export const NATIVE_HOST_NAME = 'com.product_intelligence.host';

export type ConnectionStatus = 'connected' | 'disconnected' | 'host-missing';

export interface NativeClientStatus {
  status: ConnectionStatus;
  lastError?: string;
  /** Last `task.failed` code seen from the host, for popup diagnostics. */
  lastErrorCode?: string;
}

export type EnvelopeListener = (envelope: MessageEnvelope) => void;
export type StatusListener = (status: NativeClientStatus) => void;

/** Structural subset of a runtime port, so tests can inject a fake. */
export interface NativePortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: {
    addListener(listener: (message: unknown) => void): void;
    removeListener(listener: (message: unknown) => void): void;
  };
  onDisconnect: {
    addListener(listener: () => void): void;
    removeListener(listener: () => void): void;
  };
  /** Set by the browser when the host exits with an error. */
  error?: { message?: string } | undefined;
}

export interface NativeClientOptions {
  hostName?: string;
  /** First reconnect delay; doubled per failed attempt. */
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  /** A connection that stays open this long is considered ready. */
  stableConnectionMs?: number;
  createPort?: (hostName: string) => NativePortLike;
  /** Injected for tests; reads `runtime.lastError` inside `onDisconnect`. */
  readRuntimeLastError?: () => string | undefined;
}

const DEFAULT_BASE_RECONNECT_DELAY_MS = 1_000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;
const DEFAULT_STABLE_CONNECTION_MS = 500;
const MAX_OUTBOX_SIZE = 200;

function defaultCreatePort(hostName: string): NativePortLike {
  return browser.runtime.connectNative(hostName) as unknown as NativePortLike;
}

/**
 * Reads the browser's last connection error. Chrome reports a missing host
 * here when `connectNative` still returns a port; not reading it inside the
 * disconnect handler leaves an "Unchecked runtime.lastError" entry behind.
 */
function defaultReadRuntimeLastError(): string | undefined {
  const maybeBrowser = browser as typeof browser | undefined;
  return maybeBrowser?.runtime?.lastError?.message;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isHostMissingError(error: unknown): boolean {
  return /not found|not installed|no such|host.*missing/i.test(errorMessage(error));
}

/** Reads a stable `errorCode` from a task.failed payload without trusting it. */
function errorCodeOf(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) {
    return undefined;
  }
  const value = (payload as Record<string, unknown>)['errorCode'];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Owns the native messaging port for the extension.
 *
 * Authentication happens between the native host and the desktop app
 * (`resources/native-host` sends `host.hello` over its socket); the extension
 * therefore opens the port without a custom token or extension-side hello.
 *
 * - Messages sent before the connection is ready are queued and replayed once
 *   the first valid inbound envelope arrives (or the connection stays stable).
 * - Reconnect delay grows exponentially and is reset only after readiness, so
 *   a host that accepts and immediately closes cannot spin at 1s forever.
 * - `disconnect()` is a clean shutdown: it stops reconnection timers and
 *   detaches listeners, unlike a transport-level disconnect.
 */
export class NativeClient {
  private readonly hostName: string;
  private readonly baseReconnectDelayMs: number;
  private readonly maxReconnectDelayMs: number;
  private readonly stableConnectionMs: number;
  private readonly createPort: (hostName: string) => NativePortLike;
  private readonly readRuntimeLastError: () => string | undefined;
  private readonly envelopeListeners = new Set<EnvelopeListener>();
  private readonly statusListeners = new Set<StatusListener>();
  private readonly outbox: MessageEnvelope[] = [];
  private port: NativePortLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stabilityTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private ready = false;
  private stopped = true;
  private currentStatus: NativeClientStatus = { status: 'disconnected' };

  constructor(options: NativeClientOptions = {}) {
    this.hostName = options.hostName ?? NATIVE_HOST_NAME;
    this.baseReconnectDelayMs = options.baseReconnectDelayMs ?? DEFAULT_BASE_RECONNECT_DELAY_MS;
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS;
    this.stableConnectionMs = options.stableConnectionMs ?? DEFAULT_STABLE_CONNECTION_MS;
    this.createPort = options.createPort ?? ((hostName: string) => defaultCreatePort(hostName));
    this.readRuntimeLastError = options.readRuntimeLastError ?? defaultReadRuntimeLastError;
  }

  get status(): NativeClientStatus {
    return this.currentStatus;
  }

  get connected(): boolean {
    return this.port !== null;
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** Opens the native port. No extension-side handshake is required. */
  async connect(): Promise<void> {
    this.stopped = false;
    if (this.port !== null) {
      return;
    }

    let port: NativePortLike;
    try {
      port = this.createPort(this.hostName);
    } catch (error) {
      this.setStatus({
        status: isHostMissingError(error) ? 'host-missing' : 'disconnected',
        lastError: errorMessage(error),
      });
      this.scheduleReconnect();
      return;
    }

    this.port = port;
    this.ready = false;
    port.onMessage.addListener(this.handleMessage);
    port.onDisconnect.addListener(this.handleDisconnect);
    this.setStatus({ status: 'connected' });

    this.stabilityTimer = setTimeout(() => {
      this.stabilityTimer = null;
      if (this.port !== null) {
        // The host accepted and kept the port open; treat it as ready even if
        // it never sends an envelope.
        this.markReady();
      }
    }, this.stableConnectionMs);
  }

  /** Sends an envelope, queueing it until the connection is ready. */
  send(envelope: MessageEnvelope): void {
    if (this.port !== null && this.ready) {
      try {
        this.port.postMessage(envelope);
        return;
      } catch (error) {
        this.setStatus({
          status: 'disconnected',
          lastError: errorMessage(error),
        });
        this.dropPort();
        this.scheduleReconnect();
      }
    }

    this.enqueue(envelope);
    if (this.port === null && this.stopped) {
      void this.connect();
    }
  }

  onEnvelope(listener: EnvelopeListener): () => void {
    this.envelopeListeners.add(listener);
    return () => {
      this.envelopeListeners.delete(listener);
    };
  }

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /** Clean shutdown used when the extension suspends or tests tear down. */
  disconnect(): void {
    this.stopped = true;
    this.ready = false;
    this.clearReconnectTimer();
    this.clearStabilityTimer();
    this.dropPort();
    this.envelopeListeners.clear();
    this.statusListeners.clear();
    this.reconnectAttempts = 0;
    this.setStatus({ status: 'disconnected' });
  }

  private readonly handleMessage = (message: unknown): void => {
    const parsed = MessageEnvelopeSchema.safeParse(message);
    if (!parsed.success) {
      // Stay connected but surface the drop instead of failing silently.
      this.setStatus({
        status: this.currentStatus.status,
        lastError: 'Dropped an inbound message with an invalid envelope',
      });
      return;
    }

    this.markReady();

    const envelope = parsed.data as MessageEnvelope;
    if (envelope.type === 'task.failed') {
      const errorCode = errorCodeOf(envelope.payload);
      if (errorCode !== undefined) {
        this.setStatus({ status: this.currentStatus.status, lastErrorCode: errorCode });
      }
    }
    for (const listener of this.envelopeListeners) {
      try {
        listener(envelope);
      } catch (error) {
        console.error('[native-client] envelope listener failed', error);
        this.setStatus({
          status: this.currentStatus.status,
          lastError: `Envelope listener failed: ${errorMessage(error)}`,
        });
      }
    }
  };

  private readonly handleDisconnect = (): void => {
    // `runtime.lastError` must be read synchronously inside the disconnect
    // callback, both to classify a missing host and to clear the browser's
    // "Unchecked runtime.lastError" console entry.
    const runtimeError = this.readRuntimeLastError();
    const portError = this.port?.error?.message;
    this.dropPort();
    if (this.stopped) {
      return;
    }

    const lastError = runtimeError ?? portError;
    this.setStatus({
      status:
        runtimeError !== undefined && isHostMissingError(runtimeError)
          ? 'host-missing'
          : 'disconnected',
      lastError:
        lastError === undefined || lastError.length === 0
          ? 'Native host closed the connection'
          : lastError,
    });
    this.scheduleReconnect();
  };

  private markReady(): void {
    this.ready = true;
    this.reconnectAttempts = 0;
    this.clearStabilityTimer();
    this.setStatus({ status: 'connected' });
    this.flushOutbox();
  }

  private enqueue(envelope: MessageEnvelope): void {
    this.outbox.push(envelope);
    if (this.outbox.length > MAX_OUTBOX_SIZE) {
      this.outbox.shift();
      this.setStatus({
        status: this.currentStatus.status,
        lastError: `Outbox exceeded ${MAX_OUTBOX_SIZE} messages; dropped the oldest`,
      });
    }
  }

  private flushOutbox(): void {
    if (this.port === null || !this.ready) {
      return;
    }

    while (this.outbox.length > 0) {
      const envelope = this.outbox.shift();
      if (envelope === undefined) {
        break;
      }

      try {
        this.port.postMessage(envelope);
      } catch (error) {
        this.outbox.unshift(envelope);
        this.setStatus({
          status: 'disconnected',
          lastError: errorMessage(error),
        });
        this.dropPort();
        this.scheduleReconnect();
        return;
      }
    }
  }

  private dropPort(): void {
    this.ready = false;
    this.clearStabilityTimer();

    const port = this.port;
    this.port = null;
    if (port === null) {
      return;
    }

    try {
      port.onMessage.removeListener(this.handleMessage);
      port.onDisconnect.removeListener(this.handleDisconnect);
      port.disconnect();
    } catch {
      // The port is already gone; nothing left to clean up.
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer !== null) {
      return;
    }

    const delay = Math.min(
      this.baseReconnectDelayMs * 2 ** this.reconnectAttempts,
      this.maxReconnectDelayMs,
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearStabilityTimer(): void {
    if (this.stabilityTimer !== null) {
      clearTimeout(this.stabilityTimer);
      this.stabilityTimer = null;
    }
  }

  private setStatus(status: NativeClientStatus): void {
    const lastErrorCode = status.lastErrorCode ?? this.currentStatus.lastErrorCode;
    this.currentStatus = lastErrorCode === undefined ? status : { ...status, lastErrorCode };
    for (const listener of this.statusListeners) {
      try {
        listener(this.currentStatus);
      } catch (error) {
        console.error('[native-client] status listener failed', error);
      }
    }
  }
}
