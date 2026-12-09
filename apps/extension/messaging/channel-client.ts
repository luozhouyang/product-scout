import {
  CHANNEL_HEALTH_PATH,
  CHANNEL_PATH,
  CHANNEL_PORT,
  CHANNEL_PROTOCOL_MIN_VERSION,
  CHANNEL_PROTOCOL_VERSION,
  CHANNEL_SERVICE_NAME,
  ChannelControlSchema,
  ChannelHealthSchema,
  MessageEnvelopeSchema,
  type ChannelHealth,
  type MessageEnvelope,
} from '@product-scout/contracts';
import { browser } from 'wxt/browser';

export type ConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'desktop-offline'
  | 'pairing'
  | 'unauthorized'
  | 'disconnected';

export interface ChannelClientStatus {
  status: ConnectionStatus;
  lastError?: string;
  lastErrorCode?: string;
  features?: string[];
  featuresSeen?: boolean;
}

export interface ChannelSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
}

export interface ChannelTokenStore {
  read(): Promise<string | undefined>;
  write(token: string): Promise<void>;
  clear(): Promise<void>;
}

export interface ChannelClientOptions {
  port?: number;
  /** First reconnect delay; doubled per failed attempt. */
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  tokenStore?: ChannelTokenStore;
  createSocket?: (url: string) => ChannelSocketLike;
  fetchHealth?: (port: number) => Promise<unknown>;
  extensionVersion?: string;
}

export type EnvelopeListener = (envelope: MessageEnvelope) => void;
export type StatusListener = (status: ChannelClientStatus) => void;

const DEFAULT_BASE_RECONNECT_DELAY_MS = 1_000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;
const MAX_OUTBOX_SIZE = 200;
/** Desktop close code for a revoked pairing (see the server's close-code table). */
const REVOKED_CLOSE_CODE = 4004;

function defaultTokenStore(): ChannelTokenStore {
  return {
    async read() {
      const stored = await browser.storage.local.get('channel.token');
      const token = stored['channel.token'];
      return typeof token === 'string' ? token : undefined;
    },
    async write(token) {
      await browser.storage.local.set({ 'channel.token': token });
    },
    async clear() {
      await browser.storage.local.remove('channel.token');
    },
  };
}

function defaultCreateSocket(url: string): ChannelSocketLike {
  return new WebSocket(url) as ChannelSocketLike;
}

async function defaultFetchHealth(port: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_000);
  try {
    const response = await fetch(`http://127.0.0.1:${port}${CHANNEL_HEALTH_PATH}`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Health check failed with ${response.status}`);
    }
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function defaultExtensionVersion(): string {
  const maybeBrowser = browser as typeof browser | undefined;
  return maybeBrowser?.runtime?.getManifest?.().version ?? '0.0.0';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorCodeOf(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) {
    return undefined;
  }
  const value = (payload as Record<string, unknown>)['errorCode'];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Owns the extension's local websocket connection to the desktop app.
 *
 * - The desktop is discovered through its loopback health endpoint before the
 *   socket is opened; a failed check reports `desktop-offline` and retries.
 * - The pairing token is kept in `storage.local` only and is cached for the
 *   duration of a connection so `channel.hello` is sent synchronously on open.
 * - Readiness is handshake-driven: only `channel.ready` / `channel.paired`
 *   mark the channel ready. A socket that merely stays open does not (the
 *   desktop keeps the socket open while unauthenticated during pairing), so
 *   queued envelopes are never flushed over an unauthenticated socket.
 * - Messages sent before the channel is ready are queued and replayed once the
 *   desktop acknowledges readiness.
 * - Reconnect delay grows exponentially and is reset on readiness, so a
 *   desktop that accepts and immediately closes cannot spin at 1s forever.
 * - `disconnect()` is a clean shutdown: it stops reconnection timers and
 *   detaches listeners, unlike a transport-level disconnect.
 */
export class ChannelClient {
  private readonly port: number;
  private readonly baseReconnectDelayMs: number;
  private readonly maxReconnectDelayMs: number;
  private readonly tokenStore: ChannelTokenStore;
  private readonly createSocket: (url: string) => ChannelSocketLike;
  private readonly fetchHealth: (port: number) => Promise<unknown>;
  private readonly extensionVersion: string;
  private readonly envelopeListeners = new Set<EnvelopeListener>();
  private readonly statusListeners = new Set<StatusListener>();
  private readonly outbox: MessageEnvelope[] = [];
  private socket: ChannelSocketLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private pendingTokenWrites = 0;
  private token: string | undefined;
  private ready = false;
  private stopped = true;
  private currentStatus: ChannelClientStatus = { status: 'disconnected' };

  constructor(options: ChannelClientOptions = {}) {
    this.port = options.port ?? CHANNEL_PORT;
    this.baseReconnectDelayMs = options.baseReconnectDelayMs ?? DEFAULT_BASE_RECONNECT_DELAY_MS;
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS;
    this.tokenStore = options.tokenStore ?? defaultTokenStore();
    this.createSocket = options.createSocket ?? defaultCreateSocket;
    this.fetchHealth = options.fetchHealth ?? defaultFetchHealth;
    this.extensionVersion = options.extensionVersion ?? defaultExtensionVersion();
  }

  get status(): ChannelClientStatus {
    return this.currentStatus;
  }

  get connected(): boolean {
    return this.socket !== null;
  }

  get isReady(): boolean {
    return this.ready;
  }

  async connect(): Promise<void> {
    this.stopped = false;
    if (this.socket !== null) {
      return;
    }

    this.setStatus({ status: 'connecting' });

    let health: ChannelHealth;
    try {
      const parsed = ChannelHealthSchema.safeParse(await this.fetchHealth(this.port));
      if (!parsed.success || parsed.data.service !== CHANNEL_SERVICE_NAME) {
        throw new Error('The desktop channel health response is not recognized');
      }
      const desktopMin = parsed.data.minProtocolVersion ?? parsed.data.protocolVersion;
      const desktopMax = parsed.data.protocolVersion;
      if (CHANNEL_PROTOCOL_MIN_VERSION > desktopMax || CHANNEL_PROTOCOL_VERSION < desktopMin) {
        throw new Error(
          `Channel protocol mismatch: desktop ${desktopMin}-${desktopMax}, extension ${CHANNEL_PROTOCOL_MIN_VERSION}-${CHANNEL_PROTOCOL_VERSION}`,
        );
      }
      health = parsed.data;
    } catch (error) {
      this.setStatus({ status: 'desktop-offline', lastError: errorMessage(error) });
      this.scheduleReconnect();
      return;
    }

    if (this.stopped) {
      return;
    }

    // Read the token before opening the socket so the hello frame can be sent
    // synchronously inside `onopen`. Skip the read while a write/clear is in
    // flight: a stale read would clobber a freshly cached token.
    if (this.pendingTokenWrites === 0) {
      try {
        this.token = await this.tokenStore.read();
      } catch (error) {
        this.token = undefined;
        this.setStatus({
          status: 'connecting',
          lastError: `Could not read the channel token: ${errorMessage(error)}`,
        });
      }
    }

    if (this.stopped) {
      return;
    }

    let socket: ChannelSocketLike;
    try {
      socket = this.createSocket(`ws://127.0.0.1:${this.port}${CHANNEL_PATH}`);
    } catch (error) {
      this.setStatus({ status: 'desktop-offline', lastError: errorMessage(error) });
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;
    this.ready = false;
    this.setStatus({ status: 'connecting' });

    socket.onopen = () => {
      this.sendHello();
    };
    socket.onmessage = (event) => {
      void this.handleMessage(event.data);
    };
    socket.onclose = (event) => {
      this.handleClose(event.code);
    };
    socket.onerror = () => {
      this.setStatus({ status: 'disconnected', lastError: 'Channel connection error' });
      this.dropSocket();
      this.scheduleReconnect();
    };

    // Kept for diagnostics: `health.auth` tells the UI whether to expect a
    // pairing dialog before the first envelope.
    if (health.auth === 'unpaired') {
      this.setStatus({ status: 'connecting' });
    }
  }

  /** Sends an envelope, queueing it until the channel is ready. */
  send(envelope: MessageEnvelope): void {
    if (this.socket !== null && this.ready) {
      try {
        this.socket.send(JSON.stringify(envelope));
        return;
      } catch (error) {
        this.setStatus({ status: 'disconnected', lastError: errorMessage(error) });
        this.dropSocket();
        this.scheduleReconnect();
      }
    }

    this.enqueue(envelope);
    if (this.socket === null && this.stopped) {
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
    this.dropSocket();
    this.envelopeListeners.clear();
    this.statusListeners.clear();
    this.reconnectAttempts = 0;
    this.setStatus({ status: 'disconnected' });
  }

  private sendHello(): void {
    if (this.socket === null) {
      return;
    }
    const token = this.token;
    this.socket.send(
      JSON.stringify({
        type: 'channel.hello',
        protocolVersion: CHANNEL_PROTOCOL_VERSION,
        extensionVersion: this.extensionVersion,
        ...(token === undefined ? {} : { token }),
      }),
    );
  }

  private async handleMessage(raw: unknown): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(raw));
    } catch {
      this.setStatus({ status: this.currentStatus.status, lastError: 'Dropped a non-JSON frame' });
      return;
    }

    const control = ChannelControlSchema.safeParse(parsed);
    if (control.success) {
      switch (control.data.type) {
        case 'channel.paired':
          await this.persistToken(control.data.token);
          this.markReady(control.data.features);
          return;
        case 'channel.ready':
          this.markReady(control.data.features);
          return;
        case 'channel.pairing':
          this.setStatus({ status: 'pairing' });
          return;
        case 'channel.error':
          if (control.data.code === 'AUTH_FAILED') {
            // A rejected token is terminal until the user re-pairs: clear it,
            // report `unauthorized`, and stop reconnecting so we do not retry a
            // known-bad token. The caller reconnects once the token is cleared.
            await this.forgetToken();
            this.setStatus({ status: 'unauthorized', lastError: control.data.message });
            this.dropSocket();
            return;
          }
          if (control.data.code === 'REVOKED') {
            // A revoked authorization is terminal: forget the token, report
            // `unauthorized`, and do not reconnect (which would otherwise
            // re-pair ~1s later and re-open the desktop's pairing dialog).
            await this.forgetToken();
            this.setStatus({ status: 'unauthorized', lastError: control.data.message });
            this.dropSocket();
            return;
          }
          this.setStatus({ status: 'disconnected', lastError: control.data.message });
          this.dropSocket();
          this.scheduleReconnect();
          return;
        case 'channel.hello':
          return;
      }
    }

    const envelope = MessageEnvelopeSchema.safeParse(parsed);
    if (!envelope.success) {
      this.setStatus({
        status: this.currentStatus.status,
        lastError: 'Dropped an inbound message with an invalid envelope',
      });
      return;
    }

    if (!this.ready) {
      this.setStatus({
        status: this.currentStatus.status,
        lastError: 'Dropped an envelope before the channel was ready',
      });
      return;
    }

    if (envelope.data.type === 'task.failed') {
      const errorCode = errorCodeOf(envelope.data.payload);
      if (errorCode !== undefined) {
        this.setStatus({ status: this.currentStatus.status, lastErrorCode: errorCode });
      }
    }
    for (const listener of this.envelopeListeners) {
      try {
        listener(envelope.data as MessageEnvelope);
      } catch (error) {
        console.error('[channel-client] envelope listener failed', error);
      }
    }
  }

  /**
   * Caches the token synchronously so a reconnect can send it immediately, then
   * persists it. The write is awaited so the token is durable before the
   * channel is treated as paired.
   */
  private async persistToken(token: string): Promise<void> {
    this.token = token;
    this.pendingTokenWrites += 1;
    try {
      await this.tokenStore.write(token);
    } catch (error) {
      this.setStatus({
        status: this.currentStatus.status,
        lastError: `Could not store the channel token: ${errorMessage(error)}`,
      });
    } finally {
      this.pendingTokenWrites -= 1;
    }
  }

  private async forgetToken(): Promise<void> {
    this.token = undefined;
    this.pendingTokenWrites += 1;
    try {
      await this.tokenStore.clear();
    } catch (error) {
      this.setStatus({
        status: this.currentStatus.status,
        lastError: `Could not clear the channel token: ${errorMessage(error)}`,
      });
    } finally {
      this.pendingTokenWrites -= 1;
    }
  }

  private markReady(features?: string[]): void {
    if (this.stopped || this.socket === null) {
      return;
    }
    this.ready = true;
    this.reconnectAttempts = 0;
    this.setStatus({
      status: 'connected',
      features: features ?? [],
      featuresSeen: true,
    });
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
    if (this.socket === null || !this.ready) {
      return;
    }

    while (this.outbox.length > 0) {
      const envelope = this.outbox.shift();
      if (envelope === undefined) {
        return;
      }
      try {
        this.socket.send(JSON.stringify(envelope));
      } catch (error) {
        this.outbox.unshift(envelope);
        this.setStatus({ status: 'disconnected', lastError: errorMessage(error) });
        this.dropSocket();
        this.scheduleReconnect();
        return;
      }
    }
  }

  private handleClose(code: number): void {
    this.dropSocket();
    if (this.stopped) {
      return;
    }

    if (code === REVOKED_CLOSE_CODE) {
      // The desktop revoked the pairing and closed the socket with 4004. Treat
      // it like a REVOKED error frame: forget the token, report `unauthorized`,
      // and do not reconnect, so the desktop does not re-open its pairing
      // dialog a second later.
      void this.forgetToken();
      this.setStatus({
        status: 'unauthorized',
        lastError: 'Desktop channel revoked (4004)',
      });
      return;
    }

    this.setStatus({
      status: 'disconnected',
      lastError: `Desktop channel closed (${code})`,
    });
    this.scheduleReconnect();
  }

  private dropSocket(): void {
    this.ready = false;

    const socket = this.socket;
    this.socket = null;
    if (socket === null) {
      return;
    }
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // The socket is already gone.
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

  private setStatus(status: ChannelClientStatus): void {
    const lastErrorCode = status.lastErrorCode ?? this.currentStatus.lastErrorCode;
    const features = status.features ?? this.currentStatus.features;
    const featuresSeen = status.featuresSeen ?? this.currentStatus.featuresSeen;
    this.currentStatus = {
      ...status,
      ...(lastErrorCode === undefined ? {} : { lastErrorCode }),
      ...(features === undefined ? {} : { features }),
      ...(featuresSeen === undefined ? {} : { featuresSeen }),
    };
    for (const listener of this.statusListeners) {
      try {
        listener(this.currentStatus);
      } catch (error) {
        console.error('[channel-client] status listener failed', error);
      }
    }
  }
}
