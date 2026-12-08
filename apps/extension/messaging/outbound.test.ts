import { MessageEnvelopeSchema, type MessageEnvelope } from '@product-intelligence/contracts';
import { describe, expect, it } from 'vitest';

import type { ChannelClient } from './channel-client.ts';
import { OutboundMessenger } from './outbound.ts';

const TIMESTAMP = '2026-12-07T00:00:00.000Z';

describe('OutboundMessenger', () => {
  it('emits accepted, progress and result envelopes with valid shapes', () => {
    const sent: MessageEnvelope[] = [];
    const client = {
      send: (envelope: MessageEnvelope) => {
        sent.push(envelope);
      },
    } as unknown as ChannelClient;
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

    expect(sent).toHaveLength(4);
    for (const message of sent) {
      expect(MessageEnvelopeSchema.safeParse(message).success).toBe(true);
      expect(message.source).toBe('extension');
      expect(message.target).toBe('desktop');
    }

    expect(sent[0]?.type).toBe('task.accepted');
    expect(sent[1]?.payload).toMatchObject({ progress: 0.5 });
    expect(sent[2]?.type).toBe('collect.result');
    expect(sent[2]?.payload).toMatchObject({ nextCheckpoint: 'cursor-1' });
    expect(sent[3]?.payload).toMatchObject({
      taskId: 'task-1',
      errorCode: 'EXTRACTION_FAILED',
    });
  });
});
