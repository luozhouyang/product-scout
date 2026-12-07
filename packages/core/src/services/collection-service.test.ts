import type { CollectResultPayload } from '@product-intelligence/contracts';
import { ListingRepository, type DatabaseHandle } from '@product-intelligence/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../../../tests/fixtures/database/seed.ts';
import { EventBus } from '../events/event-bus.ts';
import { CollectionService, type CollectionTransport } from './collection-service.ts';

const NOW = '2026-12-07T00:00:00.000Z';

function createIds(prefix: string): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

function payload(overrides: Partial<CollectResultPayload> = {}): CollectResultPayload {
  return {
    taskId: 'task-1',
    platform: 'etsy',
    pageUrl: 'https://www.etsy.com/search?q=wall+art',
    records: [{ externalId: '123', title: 'Wall art', url: 'https://www.etsy.com/listing/123' }],
    extractedAt: NOW,
    pageIndex: 0,
    chunkIndex: 0,
    totalChunks: 1,
    warnings: [],
    ...overrides,
  };
}

let handle: DatabaseHandle;
let events: EventBus;
let service: CollectionService;

beforeEach(() => {
  handle = createTestDatabase();
  events = new EventBus();
  service = new CollectionService({
    database: handle,
    events,
    now: () => new Date(NOW),
    createId: createIds('task'),
  });
});

afterEach(() => {
  handle.close();
});

describe('CollectionService', () => {
  it('creates a pending research task with collection, normalize and persist steps', async () => {
    const task = await service.createTask({
      goal: 'botanical wall art',
      platforms: ['etsy', 'temu'],
    });

    expect(task).toMatchObject({
      status: 'pending',
      platforms: ['etsy', 'temu'],
      progress: 0,
      createdAt: NOW,
    });

    expect(service.steps(task.id).map((step) => step.name)).toEqual([
      'collect_marketplace:etsy',
      'collect_marketplace:temu',
      'normalize',
      'persist',
    ]);
  });

  it('persists an identical chunk once and normalizes its records', async () => {
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy'] });
    const chunk = payload({ taskId: `${task.id}::etsy` });

    await service.handleResult(chunk);
    await service.handleResult(chunk);

    expect(service.getStoredResultCount(task.id)).toBe(1);
    const listing = new ListingRepository(handle.db).findByPlatformExternalId('etsy', '123');
    expect(listing?.title).toBe('Wall art');
  });

  it('shares one ingestion promise for concurrent deliveries of the same chunk', async () => {
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy'] });
    const chunk = payload({ taskId: `${task.id}::etsy` });

    await Promise.all([service.handleResult(chunk), service.handleResult(chunk)]);

    expect(service.getStoredResultCount(task.id)).toBe(1);
    const listing = new ListingRepository(handle.db).findByPlatformExternalId('etsy', '123');
    expect(listing?.title).toBe('Wall art');
  });

  it('maps platform-scoped extension task ids back to the research task', async () => {
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy', 'temu'] });

    await service.handleResult(payload({ taskId: `${task.id}::etsy`, chunkIndex: 0 }));
    await service.handleResult(
      payload({
        taskId: `${task.id}::temu`,
        platform: 'temu',
        pageUrl: 'https://www.temu.com/search_result.html?search_key=wall+art',
        chunkIndex: 0,
      }),
    );

    expect(service.getStoredResultCount(task.id)).toBe(2);
  });

  it('emits research.task.progress for every accepted chunk', async () => {
    const progress: unknown[] = [];
    events.on('research.task.progress', (event) => progress.push(event));
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy'] });

    await service.handleResult(payload({ taskId: `${task.id}::etsy` }));

    expect(progress).toHaveLength(1);
    expect(progress[0]).toMatchObject({ taskId: task.id, status: 'running' });
  });

  it('completes the task once every collection step reported completion', async () => {
    const updates: unknown[] = [];
    events.on('research.task.updated', (event) => updates.push(event));
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy'] });

    await service.handleResult(payload({ taskId: `${task.id}::etsy` }));
    service.handleCompleted(`${task.id}::etsy`);

    expect(service.status(task.id)?.status).toBe('completed');
    expect(service.status(task.id)?.progress).toBe(1);
    expect(service.steps(task.id).every((step) => step.status === 'completed')).toBe(true);
    expect(updates.at(-1)).toMatchObject({ id: task.id, status: 'completed' });
  });

  it('fails the task when the extension reports a failure', async () => {
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy'] });

    service.handleFailed(`${task.id}::etsy`, 'EXTRACTION_FAILED: captcha');

    expect(service.status(task.id)).toMatchObject({ status: 'failed', progress: 0 });
    expect(
      service.steps(task.id).find((step) => step.name === 'collect_marketplace:etsy'),
    ).toMatchObject({ status: 'failed', error: 'EXTRACTION_FAILED: captcha' });
  });

  it('rejects invalid payloads before touching the database', async () => {
    await expect(
      service.handleResult({ ...payload(), taskId: '' } as CollectResultPayload),
    ).rejects.toMatchObject({ code: 'invalid_payload' });
  });

  it('needs a transport to start collection and leaves the task pending otherwise', async () => {
    const task = await service.createTask({ goal: 'wall art', platforms: ['etsy'] });

    await expect(service.start(task.id)).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
    expect(service.status(task.id)?.status).toBe('pending');
  });

  it('pauses, resumes and cancels a running task', async () => {
    const transport: CollectionTransport = {
      sendTask: () => new Promise(() => undefined),
    };
    const running = new CollectionService({
      database: handle,
      events,
      transport,
      now: () => new Date(NOW),
      createId: createIds('running'),
    });
    const task = await running.createTask({ goal: 'wall art', platforms: ['etsy'] });

    await running.start(task.id);
    expect(running.status(task.id)?.status).toBe('running');

    expect((await running.pause(task.id)).status).toBe('paused');
    expect((await running.resume(task.id)).status).toBe('running');
    expect((await running.cancel(task.id)).status).toBe('cancelled');
  });
});
