import type { Socket } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import type { DatabaseHandle } from '@product-intelligence/database';

import { createTestDatabase, seedMarketplaceFixture } from '../fixtures/database/seed.ts';
import {
  FrameDecoder,
  MockNativeHost,
  encodeFrame,
} from '../fixtures/native-messaging/mock-host.ts';
import { FIXED_NOW } from '../fixtures/time.ts';

let handle: DatabaseHandle | undefined;
let host: MockNativeHost | undefined;

afterEach(async () => {
  await host?.close();
  host = undefined;
  handle?.close();
  handle = undefined;
});

describe('test fixtures', () => {
  it('creates a migrated in-memory database', () => {
    handle = createTestDatabase();
    expect(handle.sqlite.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
    expect(
      handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'platforms'")
        .get(),
    ).toEqual({ name: 'platforms' });
  });

  it('seeds deterministic marketplace data and is idempotent', () => {
    handle = createTestDatabase();
    const fixture = seedMarketplaceFixture(handle);

    expect(fixture.now).toBe(FIXED_NOW);
    expect(fixture.counts).toEqual({
      platforms: 2,
      sellers: 2,
      listings: 3,
      observations: 2,
      reviews: 2,
      keywords: 1,
      evidence: 3,
    });
    expect(countRows(handle, 'platforms')).toBe(2);
    expect(countRows(handle, 'sellers')).toBe(2);
    expect(countRows(handle, 'platform_listings')).toBe(3);
    expect(countRows(handle, 'listing_observations')).toBe(2);
    expect(countRows(handle, 'reviews')).toBe(2);
    expect(countRows(handle, 'keywords')).toBe(1);
    expect(countRows(handle, 'evidence')).toBe(3);

    expect(fixture.platforms.etsy.name).toBe('etsy');
    expect(fixture.platforms.temu.name).toBe('temu');
    expect(fixture.listings.botanicalPrint.title).toContain('Botanical');
    expect(fixture.listings.deskOrganizer.platformId).toBe(fixture.platforms.temu.id);
    expect(fixture.observations.initial.price).toBe(22.5);
    expect(fixture.observations.latest.price).toBe(24.5);
    expect(fixture.evidence.map((entry) => entry.id)).toContain(
      fixture.ids.evidenceListingEtsyBotanicalPrint,
    );

    const ftsCount = handle.sqlite
      .prepare("SELECT COUNT(*) AS count FROM listing_fts WHERE listing_fts MATCH 'botanical'")
      .get() as { count: number };
    expect(ftsCount.count).toBe(1);

    // Re-seeding must not duplicate rows or fail on unique constraints.
    seedMarketplaceFixture(handle);
    expect(countRows(handle, 'platforms')).toBe(2);
    expect(countRows(handle, 'platform_listings')).toBe(3);
    expect(countRows(handle, 'listing_observations')).toBe(2);
    expect(countRows(handle, 'reviews')).toBe(2);
    expect(countRows(handle, 'keywords')).toBe(1);
    expect(countRows(handle, 'evidence')).toBe(3);
  });
});

describe('native messaging frames', () => {
  it('decodes messages split across chunks', () => {
    const frame = encodeFrame({ type: 'task.accepted', taskId: 'task-1' });
    const decoder = new FrameDecoder();

    expect(decoder.push(frame.subarray(0, 2))).toEqual([]);
    expect(decoder.push(frame.subarray(2, 7))).toEqual([]);
    expect(decoder.push(frame.subarray(7))).toEqual([{ type: 'task.accepted', taskId: 'task-1' }]);
  });

  it('rejects messages above the configured limit', () => {
    const decoder = new FrameDecoder({ maxBytes: 8 });
    expect(() => decoder.push(Buffer.from([9, 0, 0, 0, 1, 2, 3, 4, 5]))).toThrow(/limit/);
  });
});

describe('MockNativeHost', () => {
  it('performs the host hello handshake and exchanges frames in both directions', async () => {
    host = await MockNativeHost.start({ token: 'fixture-token' });
    const socket = await host.connect();
    const reader = createFrameReader(socket);

    const hello = await reader.next();
    expect(hello).toMatchObject({
      type: 'host.hello',
      token: 'fixture-token',
      protocolVersion: 1,
      extensionVersion: '0.0.0-test',
    });

    socket.write(encodeFrame({ type: 'host.hello.ack', protocolVersion: 1, ok: true }));
    await expect(
      host.waitForMessage((message) => isRecord(message) && message['type'] === 'host.hello.ack'),
    ).resolves.toMatchObject({ ok: true });

    host.send({ type: 'collect.task', taskId: 'task-1' });
    await expect(reader.next()).resolves.toEqual({
      type: 'collect.task',
      taskId: 'task-1',
    });

    socket.destroy();
  });

  it('validates host.hello when acting as the desktop socket server', async () => {
    host = await MockNativeHost.start({
      role: 'desktop-server',
      token: 'fixture-token',
    });
    const socket = await host.connect();
    const reader = createFrameReader(socket);

    socket.write(
      encodeFrame({
        type: 'host.hello',
        token: 'fixture-token',
        protocolVersion: 1,
        extensionVersion: '0.0.0-test',
      }),
    );

    await expect(reader.next()).resolves.toMatchObject({
      type: 'host.hello.ack',
      ok: true,
    });

    host.send({ type: 'collect.result', taskId: 'task-1' });
    await expect(reader.next()).resolves.toEqual({
      type: 'collect.result',
      taskId: 'task-1',
    });

    socket.destroy();
  });
});

function countRows(database: DatabaseHandle, table: string): number {
  const row = database.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
    count: number;
  };
  return row.count;
}

function createFrameReader(socket: Socket): { next: (timeoutMs?: number) => Promise<unknown> } {
  const decoder = new FrameDecoder();
  const queue: unknown[] = [];
  const waiters: Array<{
    resolve: (message: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  socket.on('data', (chunk) => {
    for (const message of decoder.push(chunk)) {
      const waiter = waiters.shift();
      if (waiter === undefined) {
        queue.push(message);
      } else {
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    }
  });
  // Keep teardown noise out of test failures.
  socket.on('error', () => {});

  return {
    next(timeoutMs = 2_000): Promise<unknown> {
      if (queue.length > 0) {
        return Promise.resolve(queue.shift());
      }

      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((waiter) => waiter.timer === timer);
          if (index >= 0) {
            waiters.splice(index, 1);
          }
          reject(new Error('Timed out waiting for a native messaging frame'));
        }, timeoutMs);
        waiters.push({ resolve, timer });
      });
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
