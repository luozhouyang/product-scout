import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PairingManager } from './pairing.ts';
import { createDesktopChannelService } from './service.ts';
import { ChannelStateStore } from './state-store.ts';

let root: string;
let pairing: PairingManager;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'pi-channel-service-'));
  pairing = new PairingManager({
    store: new ChannelStateStore(path.join(root, 'channel', 'state.json')),
    createId: () => 'request-1',
    createToken: () => 'a'.repeat(64),
  });
  await pairing.load();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('createDesktopChannelService', () => {
  it('reports unpaired status and port', async () => {
    const service = createDesktopChannelService({
      pairing,
      status: () => ({ connected: false, pending: false, port: 47831 }),
      revoke: () => pairing.revoke(),
    });

    await expect(service.getStatus()).resolves.toMatchObject({
      connected: false,
      installed: false,
      auth: 'unpaired',
      port: 47831,
    });
  });

  it('revokes through the wired callback and reports the result', async () => {
    const begin = pairing.beginPairing('a'.repeat(32), '0.1.0');
    if (begin.kind !== 'pending') throw new Error('expected pending');
    await pairing.respondToPairing('request-1', true);

    const revoke = vi.fn(async () => pairing.revoke());
    const service = createDesktopChannelService({
      pairing,
      status: () => ({ connected: true, pending: false, port: 47831 }),
      revoke,
    });

    await expect(service.revokePairing()).resolves.toEqual({ revoked: true });
    expect(revoke).toHaveBeenCalledTimes(1);
    await expect(service.getStatus()).resolves.toMatchObject({ auth: 'unpaired' });
  });

  it('responds to a matching pairing request', async () => {
    const begin = pairing.beginPairing('a'.repeat(32), '0.1.0');
    if (begin.kind !== 'pending') throw new Error('expected pending');
    const service = createDesktopChannelService({
      pairing,
      status: () => ({ connected: false, pending: true, port: 47831 }),
      revoke: () => pairing.revoke(),
    });

    await expect(
      service.respondToPairing({ requestId: 'request-1', approve: false }),
    ).resolves.toEqual({ ok: true });
    await expect(begin.decision).resolves.toEqual({ approved: false, reason: 'denied' });
  });
});
