import { timingSafeEqual } from 'node:crypto';
import { chmod, mkdir, rm, stat } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

import {
  HostHelloSchema,
  MessageEnvelopeSchema,
  type MessageEnvelope,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import {
  EXTENSION_TO_HOST_MAX_BYTES,
  FrameDecoder,
  HOST_TO_EXTENSION_MAX_BYTES,
  encodeFrame,
} from './wire.ts';

export const NATIVE_HOST_PROTOCOL_VERSION = 1;

export interface NativeMessagingServerOptions {
  /** Unix socket path or Windows named pipe. */
  socketPath: string;
  /** Shared secret written by the host installer. */
  token: string;
  /** Called for every authenticated envelope from the extension. */
  onEnvelope: (envelope: MessageEnvelope) => void | Promise<void>;
  protocolVersion?: number;
  /** Inbound budget (extension -> host); defaults to 4 MB. */
  maxBytes?: number;
  onError?: (error: unknown) => void;
  /** Called when an authenticated host disconnects or errors. */
  onDisconnect?: () => void;
}

export interface NativeMessagingServer {
  readonly socketPath: string;
  readonly protocolVersion: number;
  readonly connectionCount: number;
  /** Sends a frame to every authenticated host; returns the number written. */
  send(message: unknown): number;
  close(): Promise<void>;
}

function tokensMatch(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const actualBuffer = Buffer.from(actual, 'utf8');
  return (
    expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer)
  );
}

/**
 * Refuses to steal a live socket from another app instance. A stale socket
 * (left behind by a crash) fails to connect and is removed by the caller.
 */
async function assertSocketAvailable(socketPath: string): Promise<void> {
  try {
    await stat(socketPath);
  } catch {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const probe = net.createConnection(socketPath);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      probe.destroy();
      reject(new AppError('INTERNAL_ERROR', `Native messaging socket is in use: ${socketPath}`));
    }, 500);
    timer.unref();

    const finish = (action: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      probe.destroy();
      action();
    };

    probe.once('connect', () => {
      finish(() => {
        reject(
          new AppError(
            'INTERNAL_ERROR',
            `Native messaging socket is already in use: ${socketPath}`,
          ),
        );
      });
    });
    probe.once('error', () => {
      finish(resolve);
    });
  });
}

/**
 * Starts the Electron-side IPC server. Authentication is a token handshake on
 * the first frame; only authenticated sockets later receive outbound frames.
 */
export async function startNativeMessagingServer(
  options: NativeMessagingServerOptions,
): Promise<NativeMessagingServer> {
  const protocolVersion = options.protocolVersion ?? NATIVE_HOST_PROTOCOL_VERSION;
  const maxBytes = options.maxBytes ?? EXTENSION_TO_HOST_MAX_BYTES;
  const sockets = new Set<net.Socket>();
  const isWindows = process.platform === 'win32';

  const reportError = (error: unknown): void => {
    options.onError?.(error);
  };

  if (!isWindows) {
    const directory = path.dirname(options.socketPath);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    await assertSocketAvailable(options.socketPath);
    await rm(options.socketPath, { force: true });
  }

  const server = net.createServer({ allowHalfOpen: false }, (socket) => {
    socket.setNoDelay(true);
    const decoder = new FrameDecoder({ maxBytes });
    let authenticated = false;
    let disconnecting = false;
    // Frames from one connection are handled strictly in arrival order. An
    // async handler (chunk ingestion) must finish before the next frame
    // (`task.completed`) is delivered, otherwise completion could finalize
    // the task before its result chunk is persisted.
    let envelopeQueue: Promise<void> = Promise.resolve();

    const notifyDisconnect = (): void => {
      if (disconnecting || !authenticated) {
        return;
      }
      disconnecting = true;
      sockets.delete(socket);
      try {
        options.onDisconnect?.();
      } catch (error) {
        reportError(error);
      }
    };

    socket.on('data', (chunk: Buffer) => {
      let messages: unknown[];
      try {
        messages = decoder.push(chunk);
      } catch (error) {
        // Framing/protocol violations are unrecoverable: the byte stream is
        // no longer trustworthy, so close the connection.
        reportError(error);
        socket.destroy();
        return;
      }

      for (const message of messages) {
        if (!authenticated) {
          const hello = HostHelloSchema.safeParse(message);
          if (
            !hello.success ||
            hello.data.protocolVersion !== protocolVersion ||
            !tokensMatch(options.token, hello.data.token)
          ) {
            socket.destroy();
            return;
          }

          authenticated = true;
          sockets.add(socket);
          try {
            socket.write(
              encodeFrame(
                { type: 'host.hello.ack', protocolVersion, ok: true },
                { maxBytes: HOST_TO_EXTENSION_MAX_BYTES },
              ),
            );
          } catch (error) {
            reportError(error);
            socket.destroy();
            return;
          }
          continue;
        }

        const envelope = MessageEnvelopeSchema.safeParse(message);
        if (!envelope.success) {
          // A malformed envelope from one buggy extension should not kill the
          // transport; report it and keep reading valid frames.
          reportError(
            new AppError('INVALID_DATA', 'Native messaging envelope failed validation', {
              cause: envelope.error,
            }),
          );
          continue;
        }

        envelopeQueue = envelopeQueue
          .then(() => options.onEnvelope(envelope.data))
          .catch((error: unknown) => {
            reportError(error);
          });
      }
    });

    socket.on('close', () => {
      notifyDisconnect();
    });

    socket.on('error', (error) => {
      reportError(error);
      notifyDisconnect();
    });
  });

  server.on('error', reportError);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(options.socketPath);
  });

  if (!isWindows) {
    await chmod(options.socketPath, 0o600);
  }

  let closed = false;
  return {
    socketPath: options.socketPath,
    protocolVersion,
    get connectionCount() {
      return sockets.size;
    },
    send(message: unknown): number {
      if (sockets.size === 0) {
        return 0;
      }
      const frame = encodeFrame(message, { maxBytes: HOST_TO_EXTENSION_MAX_BYTES });
      let written = 0;
      for (const socket of sockets) {
        socket.write(frame);
        written += 1;
      }
      return written;
    },
    async close(): Promise<void> {
      if (closed) {
        return;
      }
      closed = true;
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        // A server without listeners closes immediately; listening servers fire
        // the callback once remaining sockets are gone.
      });
      if (!isWindows) {
        await rm(options.socketPath, { force: true });
      }
    },
  };
}
