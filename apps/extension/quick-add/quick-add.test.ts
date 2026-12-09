import type { QuickCollectPayload } from '@product-scout/contracts';
import { beforeEach, expect, it } from 'vitest';

import type { ExtractionOutcome } from '../extractors/extraction-runtime';
import { ResultStore } from '../storage/result-store';
import { TaskStore } from '../storage/task-store';
import { QuickAddService } from './quick-add.ts';

const NOW = '2026-12-09T00:00:00.000Z';
const QUICK_ID = 'quick:9f4c1a2b-3d4e-4f50-8a9b-0c1d2e3f4a5b';

function record() {
  return {
    platform: 'etsy',
    externalId: '123',
    title: 'Wall art',
    url: 'https://www.etsy.com/listing/123',
    images: [],
  };
}

function outcome(): ExtractionOutcome {
  return {
    ok: true as const,
    page: {
      platform: 'etsy',
      url: 'https://www.etsy.com/listing/123',
      pageType: 'listing',
      detectedAt: NOW,
    },
    action: 'listing_detail' as const,
    pageUrl: 'https://www.etsy.com/listing/123?ref=share',
    durationMs: 10,
    result: {
      data: [record()],
      sourceUrl: 'https://www.etsy.com/listing/123?ref=share',
      extractedAt: NOW,
      completeness: 0.9,
      warnings: [],
    },
  } as unknown as ExtractionOutcome;
}

let store: TaskStore;
let results: ResultStore;

beforeEach(async () => {
  store = await TaskStore.open('quick-add-test');
  results = await ResultStore.open('quick-add-test');
  await store.clear();
});

function service(overrides: Partial<ConstructorParameters<typeof QuickAddService>[0]> = {}) {
  const sent: QuickCollectPayload[] = [];
  const toasts: string[] = [];
  const instance = new QuickAddService({
    store,
    results,
    send: (payload) => sent.push(payload),
    capability: () => ({ featuresSeen: true, features: ['collect.quick'] }),
    extract: async () => outcome(),
    toast: async (_tabId, message) => {
      toasts.push(message);
    },
    now: () => NOW,
    createId: () => '9f4c1a2b-3d4e-4f50-8a9b-0c1d2e3f4a5b',
    ...overrides,
  });
  return { instance, sent, toasts };
}

it('persists before sending and reports a local save', async () => {
  const { instance, sent, toasts } = service();
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });

  expect(sent).toHaveLength(1);
  expect(toasts.at(-1)).toBe('已保存，正在同步');
  const task = await store.get(QUICK_ID);
  expect(task).toMatchObject({ kind: 'quick', status: 'completed', syncedAt: undefined });
  expect(await results.listByTask(QUICK_ID)).toHaveLength(1);
});

it('does nothing when capability is unknown', async () => {
  const { instance, sent, toasts } = service({
    capability: () => ({ featuresSeen: false }),
  });
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });
  expect(sent).toHaveLength(0);
  expect(toasts.at(-1)).toBe('请先打开并连接桌面应用');
});

it('does nothing when the desktop is known incapable', async () => {
  const { instance, sent, toasts } = service({
    capability: () => ({ featuresSeen: true, features: [] }),
  });
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });
  expect(sent).toHaveLength(0);
  expect(toasts.at(-1)).toBe('请升级桌面应用');
});

it('settles on an accepted ack', async () => {
  const { instance } = service();
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });
  await instance.handleAck({ quickId: QUICK_ID, status: 'accepted', retryable: false });
  expect((await store.get(QUICK_ID))?.syncedAt).toBe(NOW);
});

it('keeps a retryable rejection unsynced', async () => {
  const { instance } = service();
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });
  await instance.handleAck({
    quickId: QUICK_ID,
    status: 'rejected',
    retryable: true,
    errorCode: 'RATE_LIMITED',
  });
  const task = await store.get(QUICK_ID);
  expect(task?.syncedAt).toBeUndefined();
  expect(task?.replayAttempts).toBe(1);
});

it('replays only unsynced quick payloads in batches', async () => {
  const { instance, sent } = service();
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });
  await instance.replay(20);
  expect(sent).toHaveLength(2);
  expect(sent[1]?.quickId).toBe(QUICK_ID);
});

it('prunes synced quick rows older than seven days', async () => {
  const { instance } = service();
  await instance.add({ tabId: 1, documentUrl: 'https://www.etsy.com/listing/123' });
  await instance.handleAck({ quickId: QUICK_ID, status: 'accepted', retryable: false });
  const task = await store.get(QUICK_ID);
  await store.put({
    ...task!,
    createdAt: '2026-11-01T00:00:00.000Z',
    syncedAt: '2026-11-01T00:00:00.000Z',
  });

  expect(await instance.prune()).toBe(1);
  expect(await store.get(QUICK_ID)).toBeUndefined();
});
