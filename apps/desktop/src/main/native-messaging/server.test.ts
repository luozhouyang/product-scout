import { mkdtemp, rm, stat } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { MessageEnvelope } from '@product-intelligence/contracts';

import { startNativeMessagingServer, type NativeMessagingServer } from './server.ts';
import { FrameDecoder, encodeFrame } from './wire.ts';

const TOKEN = 'a'.repeat(64);
const temporaryDirectories: string[] = [];
const servers: NativeMessagingServer[] = [];

async function makeSocketPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pi-native-messaging-'));
  temporaryDirectories.push(directory);
  return join(directory, 'native.sock');
}

function connect(socketPath: string): Promise<net.Socket> {
  const socket = net.createConnection(socketPath);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('error', reject);
  });
}

function waitUntil(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const poll = (): void => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error('timed out waiting for condition'));
        return;
      }
      setTimeout(poll, 5);
    };
    poll();
  });
}

function hello(token: string): unknown {
  return {
    type: 'host.hello',
    token,
    protocolVersion: 1,
    extensionVersion: '0.1.0',
  };
}

function envelope(): MessageEnvelope {
  return {
    id: 'msg-1',
    version: '1',
    type: 'task.accepted',
    timestamp: '2026-12-07T12:00:00.000Z',
    source: 'extension',
    target: 'desktop',
    payload: { taskId: 'task-1' },
  };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('startNativeMessagingServer', () => {
  it('rejects hosts that present the wrong token', async () => {
    const socketPath = await makeSocketPath();
    const received: MessageEnvelope[] = [];
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: (message) => {
        received.push(message);
      },
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    socket.write(encodeFrame(hello('wrong-token')));
    await closed;

    expect(received).toHaveLength(0);
  });

  it('authenticates, acknowledges and forwards chunked envelopes', async () => {
    const socketPath = await makeSocketPath();
    const received: MessageEnvelope[] = [];
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: (message) => {
        received.push(message);
      },
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const frames: unknown[] = [];
    const decoder = new FrameDecoder();
    socket.on('data', (chunk: Buffer) => {
      frames.push(...decoder.push(chunk));
    });

    socket.write(encodeFrame(hello(TOKEN)));
    await waitUntil(() => frames.length > 0);
    expect(frames[0]).toMatchObject({ type: 'host.hello.ack', protocolVersion: 1, ok: true });

    const frame = encodeFrame(envelope());
    socket.write(frame.subarray(0, 3));
    socket.write(frame.subarray(3, 8));
    socket.write(frame.subarray(8));
    await waitUntil(() => received.length > 0);
    expect(received[0]).toEqual(envelope());

    socket.destroy();
  });

  it('awaits an async envelope handler before dispatching the next frame', async () => {
    const socketPath = await makeSocketPath();
    const order: string[] = [];
    let release: () => void = () => undefined;
    const ingestionGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: async (message) => {
        if (message.type === 'collect.result') {
          order.push('result:start');
          await ingestionGate;
          order.push('result:end');
          return;
        }
        if (message.type === 'task.completed') {
          order.push('completed');
        }
      },
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const frames: unknown[] = [];
    const decoder = new FrameDecoder();
    socket.on('data', (chunk: Buffer) => {
      frames.push(...decoder.push(chunk));
    });

    socket.write(encodeFrame(hello(TOKEN)));
    await waitUntil(() => frames.length === 1);

    // result + completed arrive in one TCP batch and must be serialized.
    socket.write(
      Buffer.concat([
        encodeFrame({
          id: 'result-1',
          version: '1',
          type: 'collect.result',
          timestamp: '2026-12-07T12:00:00.000Z',
          source: 'extension',
          target: 'desktop',
          payload: { taskId: 'task-1' },
        }),
        encodeFrame({
          id: 'completed-1',
          version: '1',
          type: 'task.completed',
          timestamp: '2026-12-07T12:00:00.000Z',
          source: 'extension',
          target: 'desktop',
          payload: { taskId: 'task-1' },
        }),
      ]),
    );

    await waitUntil(() => order.includes('result:start'));
    await Promise.resolve();
    expect(order).not.toContain('completed');

    release();
    await waitUntil(() => order.includes('completed'));
    expect(order).toEqual(['result:start', 'result:end', 'completed']);

    socket.destroy();
  });

  it('creates a 0700 directory and 0600 Unix socket', async () => {
    if (process.platform === 'win32') {
      return;
    }

    const socketPath = await makeSocketPath();
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: () => undefined,
    });
    servers.push(server);

    const directoryMode = (await stat(join(socketPath, '..'))).mode & 0o777;
    const socketMode = (await stat(socketPath)).mode & 0o777;
    expect(directoryMode).toBe(0o700);
    expect(socketMode).toBe(0o600);
  });

  it('sends envelopes to authenticated hosts', async () => {
    const socketPath = await makeSocketPath();
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: () => undefined,
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const frames: unknown[] = [];
    const decoder = new FrameDecoder();
    socket.on('data', (chunk: Buffer) => {
      frames.push(...decoder.push(chunk));
    });

    socket.write(encodeFrame(hello(TOKEN)));
    await waitUntil(() => frames.length === 1);

    expect(server.send({ type: 'collect.task', taskId: 'task-1' })).toBe(1);
    await waitUntil(() => frames.length === 2);
    expect(frames[1]).toEqual({ type: 'collect.task', taskId: 'task-1' });
    socket.destroy();
  });

  it('notifies onDisconnect once when an authenticated host closes', async () => {
    const socketPath = await makeSocketPath();
    let disconnects = 0;
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: () => undefined,
      onDisconnect: () => {
        disconnects += 1;
      },
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const frames: unknown[] = [];
    const decoder = new FrameDecoder();
    socket.on('data', (chunk: Buffer) => {
      frames.push(...decoder.push(chunk));
    });

    socket.write(encodeFrame(hello(TOKEN)));
    await waitUntil(() => frames.length === 1);
    expect(server.connectionCount).toBe(1);

    socket.destroy();
    await waitUntil(() => disconnects === 1);
    expect(server.connectionCount).toBe(0);
  });

  it('keeps the bridge alive after an invalid envelope', async () => {
    const socketPath = await makeSocketPath();
    const received: MessageEnvelope[] = [];
    const errors: unknown[] = [];
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: (message) => {
        received.push(message);
      },
      onError: (error) => {
        errors.push(error);
      },
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const frames: unknown[] = [];
    const decoder = new FrameDecoder();
    socket.on('data', (chunk: Buffer) => {
      frames.push(...decoder.push(chunk));
    });

    socket.write(encodeFrame(hello(TOKEN)));
    await waitUntil(() => frames.length === 1);

    socket.write(encodeFrame({ type: 'not-an-envelope' }));
    await waitUntil(() => errors.length === 1);
    expect(errors[0]).toMatchObject({ code: 'INVALID_DATA' });

    socket.write(encodeFrame(envelope()));
    await waitUntil(() => received.length === 1);
    expect(received[0]).toEqual(envelope());
    expect(server.connectionCount).toBe(1);

    socket.destroy();
  });

  it('rejects a host with a mismatched protocol version', async () => {
    const socketPath = await makeSocketPath();
    const received: MessageEnvelope[] = [];
    const server = await startNativeMessagingServer({
      socketPath,
      token: TOKEN,
      onEnvelope: (message) => {
        received.push(message);
      },
    });
    servers.push(server);

    const socket = await connect(socketPath);
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    socket.write(
      encodeFrame({
        type: 'host.hello',
        token: TOKEN,
        protocolVersion: 2,
        extensionVersion: '0.1.0',
      }),
    );

    await closed;
    expect(received).toHaveLength(0);
  });
});
