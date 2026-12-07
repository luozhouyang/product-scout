import { MessageEnvelopeSchema, type MessageEnvelope } from '@product-intelligence/contracts';
import { browser } from 'wxt/browser';

export const NATIVE_HOST_NAME = 'com.product_intelligence.host';

/** Protocol version shared with `resources/native-host`. */
export const NATIVE_PROTOCOL_VERSION = 1;

/** Where the desktop installer writes the per-install native host token. */
export const NATIVE_HOST_TOKEN_STORAGE_KEY = 'nativeHostToken';

export type ConnectionStatus = 'connected' | 'disconnected' | 'host-missing';

export interface NativeClientStatus {
  status: ConnectionStatus;
  lastError?: string;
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
}

export interface NativeClientOptions {
  hostName?: string;
  token?: string;
  protocolVersion?: number;
  extensionVersion?: string;
  /** First reconnect delay; doubled per failed attempt. */
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  now?: () => string;
  createPort?: (hostName: string) => NativePortLike;
  extensionVersionFallback?: string;
}

const DEFAULT_BASE_RECONNECT_DELAY_MS = 1_000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;

function defaultCreatePort(hostName: string): NativePortLike {
  return browser.runtime.connectNative(hostName) as unknown as NativePortLike;
}

function isHostMissingError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not found|not installed|no such|host.*missing/i.test(message);
}

/**
 * Owns the native messaging port for the extension.
 *
 * - `host.hello` is always the first message after (re)connecting.
 * - Messages sent while the port is down are queued and replayed after the
 *   handshake, so an unacknowledged result is never silently dropped.
 * - `disconnect()` is a clean shutdown: it stops reconnection timers and
 *   detaches listeners, unlike a transport-level disconnect.
 */
export class NativeClient {
  private readonly options: Required<
    Pick<
      NativeClientOptions,
      'hostName' | 'protocolVersion' | 'baseReconnectDelayMs' | 'maxReconnectDelayMs'
    >
  > &
    NativeClientOptions;
  private readonly envelopeListeners = new Set<EnvelopeListener>();
  private readonly statusListeners = new Set<StatusListener>();
  private readonly outbox: MessageEnvelope[] = [];
  private port: NativePortLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private stopped = true;
  private currentStatus: NativeClientStatus = { status: 'disconnected' };

  constructor(options: NativeClientOptions = {}) {
    const hostName = options.hostName ?? NATIVE_HOST_NAME;
    this.options = {
      ...options,
      hostName,
      protocolVersion: options.protocolVersion ?? NATIVE_PROTOCOL_VERSION,
      baseReconnectDelayMs: options.baseReconnectDelayMs ?? DEFAULT_BASE_RECONNECT_DELAY_MS,
      maxReconnectDelayMs: options.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS,
    };
  }

  get status(): NativeClientStatus {
    return this.currentStatus;
  }

  get connected(): boolean {
    return this.port !== null;
  }

  /** Opens the native port and performs the `host.hello` handshake. */
  async connect(): Promise<void> {
    this.stopped = false;
    if (this.port !== null) {
      return;
    }

    let port: NativePortLike;
    try {
      const createPort =
        this.options.createPort ?? ((hostName: string) => defaultCreatePort(hostName));
      port = createPort(this.options.hostName);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setStatus({
        status: isHostMissingError(error) ? 'host-missing' : 'disconnected',
        lastError: message,
      });
      this.scheduleReconnect();
      return;
    }

    this.port = port;
    port.onMessage.addListener(this.handleMessage);
    port.onDisconnect.addListener(this.handleDisconnect);
    this.reconnectAttempts = 0;
    this.setStatus({ status: 'connected' });

    try {
      port.postMessage(this.createHello());
      this.flushOutbox();
    } catch (error) {
      this.setStatus({
        status: 'disconnected',
        lastError: error instanceof Error ? error.message : String(error),
      });
      this.dropPort();
      this.scheduleReconnect();
    }
  }

  /** Sends an envelope, queueing it until the handshake completes. */
  send(envelope: MessageEnvelope): void {
    if (this.port === null) {
      this.outbox.push(envelope);
      if (this.stopped) {
        void this.connect();
      }
      return;
    }

    try {
      this.port.postMessage(envelope);
    } catch (error) {
      this.outbox.push(envelope);
      this.setStatus({
        status: 'disconnected',
        lastError: error instanceof Error ? error.message : String(error),
      });
      this.dropPort();
      this.scheduleReconnect();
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
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.dropPort();
    this.envelopeListeners.clear();
    this.statusListeners.clear();
    this.reconnectAttempts = 0;
    this.setStatus({ status: 'disconnected' });
  }

  private readonly handleMessage = (message: unknown): void => {
    const parsed = MessageEnvelopeSchema.safeParse(message);
    if (!parsed.success) {
      console.warn('[native-client] dropped message with an invalid envelope');
      return;
    }

    const envelope = parsed.data as MessageEnvelope;
    for (const listener of this.envelopeListeners) {
      try {
        listener(envelope);
      } catch (error) {
        console.error('[native-client] envelope listener failed', error);
      }
    }
  };

  private readonly handleDisconnect = (): void => {
    this.dropPort();
    if (this.stopped) {
      return;
    }

    this.setStatus({ status: 'disconnected' });
    this.scheduleReconnect();
  };

  private dropPort(): void {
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
      this.options.baseReconnectDelayMs * 2 ** this.reconnectAttempts,
      this.options.maxReconnectDelayMs,
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }

  private flushOutbox(): void {
    while (this.outbox.length > 0 && this.port !== null) {
      const envelope = this.outbox.shift();
      if (envelope === undefined) {
        break;
      }
      this.port.postMessage(envelope);
    }
  }

  private createHello(): MessageEnvelope {
    const extensionVersion =
      this.options.extensionVersion ??
      this.readExtensionVersion() ??
      this.options.extensionVersionFallback ??
      '0.0.0';

    return {
      id: globalThis.crypto.randomUUID(),
      version: '1',
      type: 'host.hello',
      timestamp: (this.options.now ?? (() => new Date().toISOString()))(),
      source: 'extension',
      target: 'desktop',
      payload: {
        token: this.options.token ?? '',
        protocolVersion: this.options.protocolVersion,
        extensionVersion,
      },
    };
  }

  private readExtensionVersion(): string | undefined {
    try {
      return browser.runtime.getManifest().version;
    } catch {
      return undefined;
    }
  }

  private setStatus(status: NativeClientStatus): void {
    this.currentStatus = status;
    for (const listener of this.statusListeners) {
      try {
        listener(status);
      } catch (error) {
        console.error('[native-client] status listener failed', error);
      }
    }
  }
}

/** Builds the native client used by the background worker. */
export function createNativeClient(token: string): NativeClient {
  return new NativeClient({ token, extensionVersionFallback: '0.1.0' });
}
