import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import type { MessageEnvelope } from '@product-intelligence/contracts';

import { writeNativeHostConfig } from './config.ts';
import { FrameDecoder, encodeFrame } from './frames.ts';
import { NATIVE_HOST_EXTENSION_VERSION, startHost } from './host.ts';

const TOKEN = 'a'.repeat(64);

const temporaryDirectories: string[] = [];

async function makeDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pi-host-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function writeConfig(directory: string): Promise<string> {
  const configPath = join(directory, 'native-host', 'config.json');
  await writeNativeHostConfig(
    {
      socketPath: join(directory, 'native-host', 'native.sock'),
      token: TOKEN,
      protocolVersion: 1,
    },
    { configPath },
  );
  return configPath;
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

function decodeFrames(buffers: Buffer[]): unknown[] {
  if (buffers.length === 0) {
    return [];
  }
  return new FrameDecoder().push(Buffer.concat(buffers));
}

class FakeSocket extends EventEmitter {
  readonly written: Buffer[] = [];
  destroyed = false;

  setNoDelay(): this {
    return this;
  }

  write(chunk: Buffer | string, callback?: (error?: Error | null) => void): boolean {
    this.written.push(Buffer.from(chunk));
    callback?.(null);
    return true;
  }

  end(): this {
    this.emit('close');
    return this;
  }

  destroy(): this {
    this.destroyed = true;
    return this;
  }
}

class CollectWritable extends Writable {
  readonly chunks: Buffer[] = [];

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.chunks.push(Buffer.from(chunk));
    callback();
  }

  text(): string {
    return Buffer.concat(this.chunks).toString('utf8');
  }
}

class SlowWritable extends Writable {
  readonly chunks: Buffer[] = [];

  constructor(private readonly delayMs: number) {
    super();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    setTimeout(() => {
      this.chunks.push(Buffer.from(chunk));
      callback();
    }, this.delayMs);
  }
}

function validEnvelope(): MessageEnvelope {
  return {
    id: 'msg-1',
    version: '1',
    type: 'collect.result',
    timestamp: '2026-12-07T12:00:00.000Z',
    source: 'extension',
    target: 'desktop',
    payload: {
      taskId: 'task-1',
      platform: 'etsy',
      pageUrl: 'https://www.etsy.com/listing/1',
      records: [],
      extractedAt: '2026-12-07T12:00:00.000Z',
      warnings: [],
    },
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('startHost', () => {
  it('writes only frames to stdout, drops invalid envelopes and consumes hello ack', async () => {
    const directory = await makeDirectory();
    const configPath = await writeConfig(directory);
    const stdin = new PassThrough();
    const stdout = new CollectWritable();
    const stderr = new CollectWritable();
    const socket = new FakeSocket();
    let exitCode: number | undefined;

    const done = startHost({
      configPath,
      stdin,
      stdout,
      stderr,
      connect: () => {
        process.nextTick(() => socket.emit('connect'));
        return socket as unknown as net.Socket;
      },
      exit: (code) => {
        exitCode = code;
      },
    });

    await waitUntil(() => socket.written.length === 1);
    const hello = decodeFrames(socket.written)[0] as {
      type: string;
      token: string;
      protocolVersion: number;
      extensionVersion: string;
    };
    expect(hello).toEqual({
      type: 'host.hello',
      token: TOKEN,
      protocolVersion: 1,
      extensionVersion: NATIVE_HOST_EXTENSION_VERSION,
    });

    stdin.write(encodeFrame({ type: 'not.an.envelope' }));
    await waitUntil(() => stderr.text().includes('invalid envelope'));
    expect(stdout.chunks).toHaveLength(0);

    stdin.write(encodeFrame(validEnvelope()));
    await waitUntil(() => socket.written.length === 2);
    expect(decodeFrames(socket.written.slice(1))).toEqual([validEnvelope()]);

    socket.emit(
      'data',
      Buffer.concat([
        encodeFrame({ type: 'host.hello.ack', protocolVersion: 1, ok: true }),
        encodeFrame({ type: 'collect.task', taskId: 'task-1' }),
      ]),
    );
    await waitUntil(() => stdout.chunks.length > 0);
    expect(decodeFrames(stdout.chunks)).toEqual([{ type: 'collect.task', taskId: 'task-1' }]);

    socket.emit('close');
    await expect(done).resolves.toBe(0);
    expect(exitCode).toBe(0);
  });

  it('reports a missing config on stderr and exits non-zero', async () => {
    const directory = await makeDirectory();
    const stdout = new CollectWritable();
    const stderr = new CollectWritable();
    let exitCode: number | undefined;

    const done = startHost({
      configPath: join(directory, 'missing', 'config.json'),
      stdin: new PassThrough(),
      stdout,
      stderr,
      exit: (code) => {
        exitCode = code;
      },
    });

    await expect(done).resolves.toBe(1);
    expect(exitCode).toBe(1);
    expect(stdout.chunks).toHaveLength(0);
    expect(stderr.text()).toContain('config not found');
  });

  it('flushes queued stdout frames before exiting on disconnect', async () => {
    const directory = await makeDirectory();
    const configPath = await writeConfig(directory);
    const stdin = new PassThrough();
    const stdout = new SlowWritable(20);
    const stderr = new CollectWritable();
    const socket = new FakeSocket();
    let exitCode: number | undefined;

    const done = startHost({
      configPath,
      stdin,
      stdout,
      stderr,
      connect: () => {
        process.nextTick(() => socket.emit('connect'));
        return socket as unknown as net.Socket;
      },
      exit: (code) => {
        exitCode = code;
      },
    });

    await waitUntil(() => socket.written.length === 1);
    const result = { type: 'collect.result', taskId: 'task-1', records: [{ id: 'a' }] };
    socket.emit('data', encodeFrame(result));
    socket.emit('close');

    await expect(done).resolves.toBe(0);
    expect(exitCode).toBe(0);
    expect(decodeFrames(stdout.chunks)).toEqual([result]);
  });
});
