import { MessageEnvelopeSchema, type MessageEnvelope } from '@product-intelligence/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NativeClient, type NativeClientStatus, type NativePortLike } from './native-client';
import { OutboundMessenger } from './outbound';

const TIMESTAMP = '2026-12-07T00:00:00.000Z';

class FakePort implements NativePortLike {
  readonly messages: unknown[] = [];
  error: { message?: string } | undefined;
  private readonly messageListeners = new Set<(message: unknown) => void>();
  private readonly disconnectListeners = new Set<() => void>();

  readonly onMessage = {
    addListener: (listener: (message: unknown) => void): void => {
      this.messageListeners.add(listener);
    },
    removeListener: (listener: (message: unknown) => void): void => {
      this.messageListeners.delete(listener);
    },
  };

  readonly onDisconnect = {
    addListener: (listener: () => void): void => {
      this.disconnectListeners.add(listener);
    },
    removeListener: (listener: () => void): void => {
      this.disconnectListeners.delete(listener);
    },
  };

  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  disconnect(): void {
    // Intentional close from the client: do not notify.
  }

  receive(message: unknown): void {
    for (const listener of this.messageListeners) {
      listener(message);
    }
  }

  closeFromHost(error?: string): void {
    if (error !== undefined) {
      this.error = { message: error };
    }
    for (const listener of this.disconnectListeners) {
      listener();
    }
  }
}

function inbound(): MessageEnvelope {
  return {
    id: 'inbound-1',
    version: '1',
    type: 'task.progress',
    timestamp: TIMESTAMP,
    source: 'desktop',
    target: 'extension',
    payload: { taskId: 'task-1' },
  };
}

function outbound(id: string): MessageEnvelope {
  return {
    id,
    version: '1',
    type: 'task.accepted',
    timestamp: TIMESTAMP,
    source: 'extension',
    target: 'desktop',
    correlationId: 'task-1',
    payload: { taskId: 'task-1' },
  };
}

interface Harness {
  client: NativeClient;
  ports: FakePort[];
}

function createHarness(createPort?: () => NativePortLike): Harness {
  const ports: FakePort[] = [];
  const client = new NativeClient({
    baseReconnectDelayMs: 10,
    maxReconnectDelayMs: 1_000,
    stableConnectionMs: 100_000,
    createPort: () => {
      if (createPort !== undefined) {
        return createPort();
      }
      const port = new FakePort();
      ports.push(port);
      return port;
    },
  });
  return { client, ports };
}

let connected: NativeClient | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  connected?.disconnect();
  connected = null;
  vi.useRealTimers();
});

describe('NativeClient', () => {
  it('grows reconnect delay until a valid inbound envelope proves readiness', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();
    expect(ports).toHaveLength(1);

    ports[0]?.closeFromHost();
    await vi.advanceTimersByTimeAsync(9);
    expect(ports).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ports).toHaveLength(2);

    ports[1]?.closeFromHost();
    await vi.advanceTimersByTimeAsync(19);
    expect(ports).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(ports).toHaveLength(3);

    // Readiness resets the backoff to the base delay...
    ports[2]?.receive(inbound());
    expect(client.isReady).toBe(true);
    ports[2]?.closeFromHost();
    await vi.advanceTimersByTimeAsync(10);
    expect(ports).toHaveLength(4);
  });

  it('queues envelopes until the connection is ready, then flushes them', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();

    client.send(outbound('out-1'));
    expect(ports[0]?.messages).toEqual([]);

    ports[0]?.receive(inbound());
    expect(ports[0]?.messages).toHaveLength(1);
    expect(MessageEnvelopeSchema.safeParse(ports[0]?.messages[0]).success).toBe(true);
  });

  it('flushes the outbox when a connection stays stable without traffic', async () => {
    const ports: FakePort[] = [];
    const client = new NativeClient({
      baseReconnectDelayMs: 10,
      stableConnectionMs: 500,
      createPort: () => {
        const port = new FakePort();
        ports.push(port);
        return port;
      },
    });
    connected = client;
    await client.connect();
    client.send(outbound('out-1'));

    await vi.advanceTimersByTimeAsync(500);
    expect(client.isReady).toBe(true);
    expect(ports[0]?.messages).toHaveLength(1);
  });

  it('reports host-missing from runtime.lastError when connectNative returns a port', async () => {
    const ports: FakePort[] = [];
    const client = new NativeClient({
      baseReconnectDelayMs: 10,
      createPort: () => {
        const port = new FakePort();
        ports.push(port);
        return port;
      },
      readRuntimeLastError: () => 'Specified native messaging host not found.',
    });
    connected = client;

    await client.connect();
    ports[0]?.closeFromHost();

    expect(client.status).toMatchObject({
      status: 'host-missing',
      lastError: 'Specified native messaging host not found.',
    });
  });

  it('reports host-missing separately from an exited host', async () => {
    const client = new NativeClient({
      baseReconnectDelayMs: 10,
      createPort: () => {
        throw new Error('Specified native messaging host not found.');
      },
    });
    connected = client;

    await client.connect();
    expect(client.status).toMatchObject({ status: 'host-missing' });

    const ports: FakePort[] = [];
    const second = new NativeClient({
      baseReconnectDelayMs: 10,
      createPort: () => {
        const port = new FakePort();
        ports.push(port);
        return port;
      },
    });
    connected = second;
    await second.connect();
    ports[0]?.closeFromHost('Host exited unexpectedly');

    expect(second.status).toMatchObject({
      status: 'disconnected',
      lastError: 'Host exited unexpectedly',
    });
  });

  it('surfaces invalid inbound frames without dropping the connection', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();

    ports[0]?.receive({ type: 'task.progress' });

    expect(client.status.status).toBe('connected');
    expect(client.status.lastError).toContain('invalid envelope');
    expect(client.isReady).toBe(false);
  });

  it('remembers the last task.failed error code for popup diagnostics', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();

    ports[0]?.receive({
      ...inbound(),
      type: 'task.failed',
      payload: { taskId: 'task-1', error: 'page blocked', errorCode: 'EXTRACTION_FAILED' },
    });

    expect(client.status).toMatchObject({
      status: 'connected',
      lastErrorCode: 'EXTRACTION_FAILED',
    });
  });

  it('keeps lastErrorCode in the status passed to listeners after later changes', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();
    const statuses: NativeClientStatus[] = [];
    client.onStatus((status) => statuses.push(status));

    ports[0]?.receive({
      ...inbound(),
      type: 'task.failed',
      payload: { taskId: 'task-1', error: 'page blocked', errorCode: 'EXTRACTION_FAILED' },
    });
    ports[0]?.closeFromHost('Host exited unexpectedly');

    expect(statuses.at(-1)).toMatchObject({
      status: 'disconnected',
      lastError: 'Host exited unexpectedly',
      lastErrorCode: 'EXTRACTION_FAILED',
    });
  });

  it('does not reconnect after a clean disconnect', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();
    expect(ports).toHaveLength(1);

    client.disconnect();
    ports[0]?.closeFromHost();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(ports).toHaveLength(1);
  });
});

describe('OutboundMessenger', () => {
  it('emits accepted, progress and result envelopes with valid shapes', async () => {
    const { client, ports } = createHarness();
    connected = client;
    await client.connect();
    ports[0]?.receive(inbound());

    const messenger = new OutboundMessenger(client, () => TIMESTAMP);
    messenger.taskAccepted({
      taskId: 'task-1',
      status: 'accepted',
      recordsCollected: 0,
      updatedAt: TIMESTAMP,
    });
    messenger.taskProgress({
      taskId: 'task-1',
      status: 'running',
      recordsCollected: 2,
      resultCount: 1,
      maxItems: 4,
      updatedAt: TIMESTAMP,
    });
    messenger.collectResult({
      resultId: 'task-1:0:0',
      taskId: 'task-1',
      platform: 'etsy',
      pageUrl: 'https://www.etsy.com/search?q=test',
      records: [{ id: 1 }],
      extractedAt: TIMESTAMP,
      warnings: [],
      receivedAt: TIMESTAMP,
      pageIndex: 0,
      chunkIndex: 0,
      nextCheckpoint: 'cursor-1',
    });
    messenger.taskFailed(
      {
        taskId: 'task-1',
        status: 'failed',
        recordsCollected: 2,
        error: 'page blocked',
        errorCode: 'EXTRACTION_FAILED',
        updatedAt: TIMESTAMP,
      },
      'page blocked',
    );

    const sent = ports[0]?.messages ?? [];
    expect(sent).toHaveLength(4);
    for (const message of sent) {
      expect(MessageEnvelopeSchema.safeParse(message).success).toBe(true);
      expect((message as MessageEnvelope).source).toBe('extension');
      expect((message as MessageEnvelope).target).toBe('desktop');
    }

    expect((sent[0] as MessageEnvelope).type).toBe('task.accepted');
    expect((sent[1] as MessageEnvelope).payload).toMatchObject({ progress: 0.5 });
    expect((sent[2] as MessageEnvelope).type).toBe('collect.result');
    expect((sent[2] as MessageEnvelope).payload).toMatchObject({
      nextCheckpoint: 'cursor-1',
    });
    expect((sent[3] as MessageEnvelope).payload).toMatchObject({
      taskId: 'task-1',
      errorCode: 'EXTRACTION_FAILED',
    });
  });
});
