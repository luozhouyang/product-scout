import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { MessageEnvelope } from '@product-intelligence/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

import { PairingManager } from './pairing.ts';
import { startChannelServer, type ChannelServer } from './server.ts';
import { ChannelStateStore } from './state-store.ts';

const EXTENSION_ID = 'a'.repeat(32);
const ORIGIN = `chrome-extension://${EXTENSION_ID}`;

let root: string;
let server: ChannelServer | undefined;
let pairing: PairingManager;
const received: MessageEnvelope[] = [];

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'pi-channel-server-'));
  received.length = 0;
  pairing = new PairingManager({
    store: new ChannelStateStore(path.join(root, 'channel', 'state.json')),
    createToken: () => 'a'.repeat(64),
    pendingTimeoutMs: 5_000,
  });
  await pairing.load();
  server = await startChannelServer({
    port: 0,
    pairing,
    appVersion: '0.1.0',
    onEnvelope: (envelope) => {
      received.push(envelope);
    },
  });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(root, { recursive: true, force: true });
});

function openSocket(origin = ORIGIN): Promise<WebSocket> {
  const port = server?.port;
  if (port === undefined) throw new Error('server not started');
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

function nextMessage(socket: WebSocket): Promise<unknown> {
  return new Promise((resolve) => {
    socket.once('message', (data) => resolve(JSON.parse(data.toString())));
  });
}

function envelope(): MessageEnvelope {
  return {
    id: 'message-1',
    version: '1',
    timestamp: '2026-12-08T00:00:00.000Z',
    type: 'task.progress',
    source: 'extension',
    target: 'desktop',
    payload: { taskId: 'task-1', progress: 0.5 },
  };
}

describe('ChannelServer', () => {
  it('serves health without an origin and rejects a web origin', async () => {
    const ok = await fetch(`http://127.0.0.1:${server?.port}/health`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      service: 'product-intelligence',
      protocolVersion: 1,
      auth: 'unpaired',
    });

    const blocked = await fetch(`http://127.0.0.1:${server?.port}/health`, {
      headers: { origin: 'https://evil.example' },
    });
    expect(blocked.status).toBe(403);
  });

  it('rejects websocket connections without an extension origin', async () => {
    await expect(openSocket('https://evil.example')).rejects.toThrow();
  });

  it('pairs after approval, then accepts envelopes', async () => {
    const socket = await openSocket();
    const pairingMessage = nextMessage(socket);
    pairing.on('pairingRequest', (request: { requestId: string }) => {
      void pairing.respondToPairing(request.requestId, true);
    });

    socket.send(
      JSON.stringify({
        type: 'channel.hello',
        protocolVersion: 1,
        extensionVersion: '0.1.0',
      }),
    );

    await expect(pairingMessage).resolves.toMatchObject({ type: 'channel.pairing' });
    await expect(nextMessage(socket)).resolves.toMatchObject({
      type: 'channel.paired',
      token: 'a'.repeat(64),
    });

    socket.send(JSON.stringify(envelope()));
    await vi.waitFor(() => {
      expect(received).toHaveLength(1);
    });
    expect(server?.connectionCount).toBe(1);
    socket.close();
  });

  it('authenticates a token on reconnect and enforces one active connection', async () => {
    const first = await openSocket();
    pairing.on('pairingRequest', (request: { requestId: string }) => {
      void pairing.respondToPairing(request.requestId, true);
    });
    first.send(
      JSON.stringify({ type: 'channel.hello', protocolVersion: 1, extensionVersion: '0.1.0' }),
    );
    await nextMessage(first); // pairing
    await nextMessage(first); // paired

    const second = await openSocket();
    second.send(
      JSON.stringify({
        type: 'channel.hello',
        protocolVersion: 1,
        extensionVersion: '0.1.0',
        token: 'a'.repeat(64),
      }),
    );
    await expect(nextMessage(second)).resolves.toMatchObject({ type: 'channel.ready' });

    await vi.waitFor(() => {
      expect(first.readyState).toBe(WebSocket.CLOSED);
    });
    expect(server?.connectionCount).toBe(1);
    second.close();
  });

  it('closes an already-paired extension when the token is wrong', async () => {
    const socket = await openSocket();
    pairing.on('pairingRequest', (request: { requestId: string }) => {
      void pairing.respondToPairing(request.requestId, true);
    });
    socket.send(
      JSON.stringify({ type: 'channel.hello', protocolVersion: 1, extensionVersion: '0.1.0' }),
    );
    await nextMessage(socket);
    await nextMessage(socket);

    const bad = await openSocket();
    bad.send(
      JSON.stringify({
        type: 'channel.hello',
        protocolVersion: 1,
        extensionVersion: '0.1.0',
        token: 'b'.repeat(64),
      }),
    );
    await expect(nextMessage(bad)).resolves.toMatchObject({
      type: 'channel.error',
      code: 'AUTH_FAILED',
    });
  });

  it('sends envelopes only to the authenticated socket', async () => {
    expect(server?.send(envelope())).toBe(0);
  });
});
