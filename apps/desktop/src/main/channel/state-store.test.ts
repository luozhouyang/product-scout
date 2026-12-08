import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ChannelStateStore, DEFAULT_CHANNEL_STATE } from './state-store.ts';

let root: string | undefined;

afterEach(async () => {
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true });
    root = undefined;
  }
});

async function createStore(): Promise<{ store: ChannelStateStore; filePath: string }> {
  root = await mkdtemp(path.join(tmpdir(), 'pi-channel-state-'));
  const filePath = path.join(root, 'channel', 'state.json');
  return { store: new ChannelStateStore(filePath), filePath };
}

describe('ChannelStateStore', () => {
  it('returns the default state when the file is missing', async () => {
    const { store } = await createStore();
    await expect(store.read()).resolves.toEqual(DEFAULT_CHANNEL_STATE);
  });

  it('writes 0600 state in a 0700 directory and reads it back', async () => {
    const { store, filePath } = await createStore();
    const state = {
      ...DEFAULT_CHANNEL_STATE,
      extensionId: 'a'.repeat(32),
      extensionVersion: '0.1.0',
      token: 'a'.repeat(64),
      pairedAt: '2026-12-08T00:00:00.000Z',
      lastSeenAt: '2026-12-08T00:00:00.000Z',
    };

    await store.write(state);

    expect((await stat(filePath)).mode & 0o777).toBe(0o600);
    expect((await stat(path.dirname(filePath))).mode & 0o777).toBe(0o700);
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toMatchObject({
      extensionId: 'a'.repeat(32),
      token: 'a'.repeat(64),
    });
  });

  it('merges partial updates without losing paired fields', async () => {
    const { store } = await createStore();
    await store.write({
      ...DEFAULT_CHANNEL_STATE,
      extensionId: 'a'.repeat(32),
      token: 'a'.repeat(64),
    });

    await store.update({ legacyCleanupVersion: 1 });

    await expect(store.read()).resolves.toMatchObject({
      extensionId: 'a'.repeat(32),
      token: 'a'.repeat(64),
      legacyCleanupVersion: 1,
    });
  });
});
