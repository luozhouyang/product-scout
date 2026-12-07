import { once } from 'node:events';
import net from 'node:net';
import type { Readable, Writable } from 'node:stream';

import { MessageEnvelopeSchema, type NativeHostConfig } from '@product-intelligence/contracts';

import type { NativeHostConfigOptions } from './config.ts';
import { readNativeHostConfig } from './config.ts';
import {
  EXTENSION_TO_HOST_MAX_BYTES,
  FrameDecoder,
  HOST_TO_EXTENSION_MAX_BYTES,
  encodeFrame,
} from './frames.ts';

export const NATIVE_HOST_EXTENSION_VERSION = '0.1.0';

export interface StartHostOptions {
  configPath?: string;
  userDataDir?: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
  connect?: (socketPath: string) => net.Socket;
  extensionVersion?: string;
  exit?: (code: number) => void;
}

function toConfigOptions(options: StartHostOptions): NativeHostConfigOptions {
  const result: NativeHostConfigOptions = {};
  if (options.configPath !== undefined) {
    result.configPath = options.configPath;
  }
  if (options.userDataDir !== undefined) {
    result.userDataDir = options.userDataDir;
  }
  if (options.platform !== undefined) {
    result.platform = options.platform;
  }
  if (options.home !== undefined) {
    result.home = options.home;
  }
  if (options.env !== undefined) {
    result.env = options.env;
  }
  return result;
}

function writeStderr(stderr: Writable, message: string): void {
  // stdout is reserved for protocol frames only.
  stderr.write(`[native-host] ${message}\n`);
}

function isHandshakeMessage(message: unknown): boolean {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === 'host.hello.ack'
  );
}

/**
 * Runs the Chrome Native Messaging stdio host: reads frames from stdin,
 * forwards validated envelopes to the Electron socket, and writes frames
 * received from the socket back to stdout.
 *
 * The entry point (`src/index.ts`) calls this exactly once; importing the
 * module has no side effects.
 */
export async function startHost(options: StartHostOptions = {}): Promise<number> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const exit = options.exit ?? ((code: number) => process.exit(code));

  let config: NativeHostConfig;
  try {
    ({ config } = await readNativeHostConfig(toConfigOptions(options)));
  } catch (error) {
    writeStderr(stderr, error instanceof Error ? error.message : String(error));
    exit(1);
    return 1;
  }

  const connect = options.connect ?? ((socketPath: string) => net.createConnection(socketPath));
  const socket = connect(config.socketPath);

  try {
    await Promise.race([
      once(socket, 'connect'),
      once(socket, 'error').then(([error]) => Promise.reject(error)),
    ]);
  } catch (error) {
    writeStderr(
      stderr,
      `failed to connect to ${config.socketPath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    socket.destroy();
    exit(1);
    return 1;
  }

  socket.setNoDelay(true);

  const toExtensionDecoder = new FrameDecoder({ maxBytes: HOST_TO_EXTENSION_MAX_BYTES });
  const fromExtensionDecoder = new FrameDecoder({ maxBytes: EXTENSION_TO_HOST_MAX_BYTES });

  let finished = false;
  // Serialize stdout writes and keep their completion callbacks so shutdown
  // never truncates a frame that is still queued in the pipe.
  let stdoutChain: Promise<void> = Promise.resolve();

  const enqueueStdout = (frame: Buffer): void => {
    stdoutChain = stdoutChain.then(
      () =>
        new Promise<void>((resolve) => {
          try {
            stdout.write(frame, (error?: Error | null) => {
              if (error !== undefined && error !== null) {
                writeStderr(stderr, `stdout write failed: ${error.message}`);
              }
              resolve();
            });
          } catch (error) {
            writeStderr(stderr, error instanceof Error ? error.message : String(error));
            resolve();
          }
        }),
    );
  };

  return new Promise<number>((resolve) => {
    const finish = (code: number, reason?: string): void => {
      if (finished) {
        return;
      }
      finished = true;
      if (reason !== undefined) {
        writeStderr(stderr, reason);
      }
      stdin.removeAllListeners('data');
      stdin.removeAllListeners('end');
      stdin.removeAllListeners('error');
      socket.destroy();
      void stdoutChain.then(() => {
        exit(code);
        resolve(code);
      });
    };

    socket.on('data', (chunk: Buffer) => {
      try {
        for (const message of toExtensionDecoder.push(chunk)) {
          if (isHandshakeMessage(message)) {
            continue;
          }
          enqueueStdout(encodeFrame(message, { maxBytes: HOST_TO_EXTENSION_MAX_BYTES }));
        }
      } catch (error) {
        finish(1, error instanceof Error ? error.message : String(error));
      }
    });

    socket.on('close', () => finish(0));

    socket.on('error', (error) => {
      finish(1, `socket error: ${error.message}`);
    });

    stdin.on('data', (chunk: Buffer | string) => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      try {
        for (const message of fromExtensionDecoder.push(buffer)) {
          const envelope = MessageEnvelopeSchema.safeParse(message);
          if (!envelope.success) {
            writeStderr(stderr, 'dropped extension message with an invalid envelope');
            continue;
          }
          socket.write(encodeFrame(envelope.data, { maxBytes: EXTENSION_TO_HOST_MAX_BYTES }));
        }
      } catch (error) {
        finish(1, error instanceof Error ? error.message : String(error));
      }
    });

    stdin.on('end', () => {
      socket.end();
    });

    stdin.on('error', (error: Error) => {
      finish(1, `stdin error: ${error.message}`);
    });

    try {
      socket.write(
        encodeFrame(
          {
            type: 'host.hello',
            token: config.token,
            protocolVersion: config.protocolVersion,
            extensionVersion: options.extensionVersion ?? NATIVE_HOST_EXTENSION_VERSION,
          },
          { maxBytes: HOST_TO_EXTENSION_MAX_BYTES },
        ),
      );
    } catch (error) {
      finish(1, error instanceof Error ? error.message : String(error));
    }
  });
}
