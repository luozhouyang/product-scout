import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HostHello, HostHelloAck } from '@product-intelligence/contracts';

/** Default token used by the mock host unless a test overrides it. */
export const DEFAULT_MOCK_NATIVE_HOST_TOKEN = 'test-native-host-token';

export const MOCK_NATIVE_HOST_PROTOCOL_VERSION = 1;

export const DEFAULT_MAX_FRAME_BYTES = 4 * 1024 * 1024;

/** Native Messaging frames use a 4-byte little-endian payload length prefix. */
export function encodeFrame(message: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(message), 'utf8');
  const frame = Buffer.allocUnsafe(4 + payload.length);
  frame.writeUInt32LE(payload.length, 0);
  payload.copy(frame, 4);
  return frame;
}

export interface FrameDecoderOptions {
  /** Largest accepted payload, in bytes. Defaults to 4 MB. */
  maxBytes?: number;
}

export class FrameDecoder {
  private buffer: Buffer = Buffer.alloc(0);
  private readonly maxBytes: number;

  constructor(options: FrameDecoderOptions = {}) {
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_FRAME_BYTES;
  }

  /** Push a transport chunk and return every complete message it produced. */
  push(chunk: Buffer | Uint8Array | string): unknown[] {
    const bytes =
      typeof chunk === 'string'
        ? Buffer.from(chunk, 'utf8')
        : Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk);
    this.buffer = this.buffer.length === 0 ? bytes : Buffer.concat([this.buffer, bytes]);

    const messages: unknown[] = [];
    while (this.buffer.length >= 4) {
      const length = this.buffer.readUInt32LE(0);
      if (length > this.maxBytes) {
        throw new Error(
          `Native messaging frame of ${length} bytes exceeds the ${this.maxBytes} byte limit`,
        );
      }
      if (this.buffer.length < 4 + length) {
        break;
      }

      const payload = this.buffer.subarray(4, 4 + length);
      this.buffer = this.buffer.subarray(4 + length);
      messages.push(JSON.parse(payload.toString('utf8')) as unknown);
    }

    return messages;
  }
}

export type MockNativeHostRole = 'native-host' | 'desktop-server';

export interface MockNativeHostOptions {
  /**
   * `native-host` (default) sends `host.hello` as soon as a peer connects.
   * `desktop-server` waits for, validates and acknowledges the peer's hello.
   */
  role?: MockNativeHostRole;
  token?: string;
  protocolVersion?: number;
  extensionVersion?: string;
  /** Reuse an explicit socket path instead of creating a temp directory. */
  socketPath?: string;
  maxBytes?: number;
  /** Reply to a valid `host.hello` when acting as the desktop server. */
  autoAcknowledge?: boolean;
}

interface MessageWaiter {
  predicate: (message: unknown) => boolean;
  resolve: (message: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ConnectionWaiter {
  resolve: (socket: Socket) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

type MockHostEvent = 'connection' | 'message' | 'handshake' | 'error';
type MockHostListener = (payload: unknown) => void;

/**
 * In-process peer for Native Messaging integration tests.
 *
 * The mock listens on a temporary Unix socket / named pipe, speaks the same
 * 4-byte little-endian frame protocol as the real host and can either play the
 * host role (send `host.hello`) or the desktop socket-server role (validate
 * and acknowledge `host.hello`).
 *
 * ```ts
 * const host = await MockNativeHost.start({ token: 'secret' });
 * const socket = await host.connect();
 * host.send({ type: 'collect.task', taskId: 'task-1' });
 * await host.close(); // closes sockets and removes the temp directory
 * ```
 */
export class MockNativeHost {
  readonly token: string;
  readonly protocolVersion: number;
  readonly extensionVersion: string;
  readonly role: MockNativeHostRole;

  private readonly maxBytes: number;
  private readonly autoAcknowledge: boolean;
  private readonly listeners = new Map<MockHostEvent, Set<MockHostListener>>();
  private readonly sockets = new Set<Socket>();
  private readonly messages: unknown[] = [];
  private readonly messageWaiters = new Set<MessageWaiter>();
  private readonly connectionWaiters = new Set<ConnectionWaiter>();
  private readonly explicitSocketPath: string | undefined;
  private server: Server | undefined;
  private socketPathValue: string | undefined;
  private ownedDirectory: string | undefined;
  private closed = false;
  private lastErrorValue: Error | undefined;

  private constructor(options: MockNativeHostOptions = {}) {
    this.role = options.role ?? 'native-host';
    this.token = options.token ?? DEFAULT_MOCK_NATIVE_HOST_TOKEN;
    this.protocolVersion = options.protocolVersion ?? MOCK_NATIVE_HOST_PROTOCOL_VERSION;
    this.extensionVersion = options.extensionVersion ?? '0.0.0-test';
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_FRAME_BYTES;
    this.autoAcknowledge = options.autoAcknowledge ?? true;
    this.explicitSocketPath = options.socketPath;
  }

  static async start(options: MockNativeHostOptions = {}): Promise<MockNativeHost> {
    const host = new MockNativeHost(options);
    await host.listen();
    return host;
  }

  get socketPath(): string {
    if (this.socketPathValue === undefined) {
      throw new Error('MockNativeHost has not started listening yet');
    }
    return this.socketPathValue;
  }

  get lastError(): Error | undefined {
    return this.lastErrorValue;
  }

  get receivedMessages(): readonly unknown[] {
    return this.messages;
  }

  get connected(): boolean {
    return this.sockets.size > 0;
  }

  on(event: MockHostEvent, listener: MockHostListener): this {
    const listeners = this.listeners.get(event) ?? new Set<MockHostListener>();
    listeners.add(listener);
    this.listeners.set(event, listeners);
    return this;
  }

  off(event: MockHostEvent, listener: MockHostListener): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  /** Open a peer connection to this mock host. */
  connect(): Promise<Socket> {
    if (this.closed) {
      return Promise.reject(new Error('MockNativeHost is closed'));
    }

    return new Promise<Socket>((resolve, reject) => {
      const socket = createConnection(this.socketPath);
      const onConnect = () => {
        socket.off('error', onError);
        resolve(socket);
      };
      const onError = (error: Error) => {
        socket.off('connect', onConnect);
        reject(error);
      };
      socket.once('connect', onConnect);
      socket.once('error', onError);
    });
  }

  /** Resolve with the first connected peer, or wait for the next one. */
  waitForConnection(timeoutMs = 2_000): Promise<Socket> {
    const existing = this.firstSocket();
    if (existing !== undefined) {
      return Promise.resolve(existing);
    }
    if (this.closed) {
      return Promise.reject(new Error('MockNativeHost is closed'));
    }

    return new Promise<Socket>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.connectionWaiters.delete(waiter);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for a connection`));
      }, timeoutMs);
      const waiter: ConnectionWaiter = { resolve, reject, timer };
      this.connectionWaiters.add(waiter);
    });
  }

  /** Send a frame to every connected peer. */
  send(message: unknown): void {
    const sockets = [...this.sockets].filter((socket) => !socket.destroyed);
    if (sockets.length === 0) {
      throw new Error('No connected MockNativeHost peer');
    }
    for (const socket of sockets) {
      this.sendTo(socket, message);
    }
  }

  /** Send a frame to one specific peer. */
  sendTo(socket: Socket, message: unknown): void {
    if (socket.destroyed) {
      throw new Error('Cannot write to a destroyed MockNativeHost socket');
    }
    socket.write(encodeFrame(message));
  }

  /**
   * Wait for a decoded frame. Already-received frames are searched first, so
   * callers cannot miss a message because it arrived before the await.
   */
  waitForMessage(
    predicate: (message: unknown) => boolean = () => true,
    timeoutMs = 2_000,
  ): Promise<unknown> {
    const existing = this.messages.find(predicate);
    if (existing !== undefined) {
      return Promise.resolve(existing);
    }
    if (this.closed) {
      return Promise.reject(new Error('MockNativeHost is closed'));
    }

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.messageWaiters.delete(waiter);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for a message`));
      }, timeoutMs);
      const waiter: MessageWaiter = { predicate, resolve, reject, timer };
      this.messageWaiters.add(waiter);
    });
  }

  /** Stop listening, destroy peers and remove the temporary socket. */
  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    const error = new Error('MockNativeHost closed');
    for (const waiter of this.messageWaiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.messageWaiters.clear();
    for (const waiter of this.connectionWaiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.connectionWaiters.clear();

    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();

    const server = this.server;
    if (server !== undefined) {
      await new Promise<void>((resolve) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
      });
      this.server = undefined;
    }

    if (this.socketPathValue !== undefined) {
      if (process.platform !== 'win32') {
        await rm(this.socketPathValue, { force: true });
      }
      this.socketPathValue = undefined;
    }
    if (this.ownedDirectory !== undefined) {
      await rm(this.ownedDirectory, { recursive: true, force: true });
      this.ownedDirectory = undefined;
    }

    this.listeners.clear();
  }

  private async listen(): Promise<void> {
    if (this.explicitSocketPath !== undefined) {
      this.socketPathValue = this.explicitSocketPath;
    } else if (process.platform === 'win32') {
      // Node maps socket paths to named pipes on Windows; keep it short and unique.
      this.socketPathValue = `\\\\.\\pipe\\pi-native-${process.pid}-${randomBytes(6).toString('hex')}`;
    } else {
      this.ownedDirectory = await mkdtemp(join(tmpdir(), 'pi-native-'));
      this.socketPathValue = join(this.ownedDirectory, 'native.sock');
    }

    const server = createServer({ allowHalfOpen: false }, (socket) => {
      this.accept(socket);
    });
    this.server = server;
    server.on('error', (error) => {
      this.emitError(error);
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(this.socketPath);
      });
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private accept(socket: Socket): void {
    if (this.closed) {
      socket.destroy();
      return;
    }

    this.sockets.add(socket);
    socket.once('close', () => {
      this.sockets.delete(socket);
    });
    socket.on('error', (error) => {
      this.emitError(error);
    });

    const decoder = new FrameDecoder({ maxBytes: this.maxBytes });
    let handshakeSeen = false;

    socket.on('data', (chunk) => {
      let frames: unknown[];
      try {
        frames = decoder.push(chunk);
      } catch (error) {
        this.emitError(toError(error));
        socket.destroy();
        return;
      }

      for (const frame of frames) {
        if (this.role === 'desktop-server' && !handshakeSeen) {
          if (!isValidHostHello(frame, this.token, this.protocolVersion)) {
            this.emitError(new Error('Rejected invalid host.hello handshake'));
            socket.destroy();
            return;
          }
          handshakeSeen = true;
          this.emit('handshake', frame);
          if (this.autoAcknowledge) {
            const ack: HostHelloAck = {
              type: 'host.hello.ack',
              protocolVersion: this.protocolVersion,
              ok: true,
            };
            this.sendTo(socket, ack);
          }
        } else if (this.role === 'native-host' && !handshakeSeen && isHostHelloAck(frame)) {
          handshakeSeen = true;
          this.emit('handshake', frame);
        }

        this.dispatchMessage(frame, socket);
      }
    });

    for (const waiter of this.connectionWaiters) {
      clearTimeout(waiter.timer);
      this.connectionWaiters.delete(waiter);
      waiter.resolve(socket);
    }

    this.emit('connection', socket);

    if (this.role === 'native-host') {
      const hello: HostHello = {
        type: 'host.hello',
        token: this.token,
        protocolVersion: this.protocolVersion,
        extensionVersion: this.extensionVersion,
      };
      this.sendTo(socket, hello);
    }
  }

  private dispatchMessage(message: unknown, socket: Socket): void {
    this.messages.push(message);
    this.emit('message', message);

    for (const waiter of [...this.messageWaiters]) {
      if (!waiter.predicate(message)) {
        continue;
      }
      clearTimeout(waiter.timer);
      this.messageWaiters.delete(waiter);
      waiter.resolve(message);
    }

    // Keep the socket parameter meaningful for future callers that add
    // per-connection filtering without changing the public event payload.
    void socket;
  }

  private firstSocket(): Socket | undefined {
    for (const socket of this.sockets) {
      if (!socket.destroyed) {
        return socket;
      }
    }
    return undefined;
  }

  private emit(event: MockHostEvent, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload);
    }
  }

  private emitError(error: Error): void {
    this.lastErrorValue = error;
    this.emit('error', error);
  }
}

function isValidHostHello(
  value: unknown,
  token: string,
  protocolVersion: number,
): value is HostHello {
  return (
    isRecord(value) &&
    value['type'] === 'host.hello' &&
    value['token'] === token &&
    value['protocolVersion'] === protocolVersion &&
    typeof value['extensionVersion'] === 'string'
  );
}

function isHostHelloAck(value: unknown): value is HostHelloAck {
  return (
    isRecord(value) &&
    value['type'] === 'host.hello.ack' &&
    typeof value['protocolVersion'] === 'number' &&
    typeof value['ok'] === 'boolean'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
