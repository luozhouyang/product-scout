import type { ResearchService } from '@product-intelligence/core';
import type { ResearchTask } from '@product-intelligence/contracts';
import { describe, expect, it, vi } from 'vitest';

import { RESEARCH_IPC_CHANNELS, createResearchIpcHandlers } from './research';

const TASK: ResearchTask = {
  id: 'task-1',
  name: 'wall art',
  status: 'pending',
  input: { goal: 'wall art', platforms: ['etsy'] },
  platforms: ['etsy'],
  progress: 0,
  createdAt: '2026-12-07T00:00:00.000Z',
};

function fakeService(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    create: vi.fn(),
    list: vi.fn(() => [TASK]),
    get: vi.fn(() => TASK),
    update: vi.fn(() => ({ ...TASK, name: 'renamed' })),
    delete: vi.fn(() => true),
    start: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    rerunStep: vi.fn(),
    ...overrides,
  };
}

describe('research IPC handlers', () => {
  it('exposes the crud channels alongside the lifecycle controls', () => {
    expect(RESEARCH_IPC_CHANNELS).toEqual([
      'research.create',
      'research.list',
      'research.get',
      'research.update',
      'research.delete',
      'research.start',
      'research.pause',
      'research.resume',
      'research.cancel',
      'research.rerunStep',
    ]);
  });

  it('renames a task and returns the updated row', async () => {
    const service = fakeService();
    const handlers = createResearchIpcHandlers(service as unknown as ResearchService);

    await expect(
      handlers['research.update']({ id: 'task-1', name: 'renamed' }),
    ).resolves.toMatchObject({ id: 'task-1', name: 'renamed' });
    expect(service.update).toHaveBeenCalledWith('task-1', 'renamed');
  });

  it('rejects a missing task when renaming', async () => {
    const service = fakeService({ update: vi.fn(() => undefined) });
    const handlers = createResearchIpcHandlers(service as unknown as ResearchService);

    await expect(
      handlers['research.update']({ id: 'missing', name: 'renamed' }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      context: { reason: 'not_found', taskId: 'missing' },
    });
  });

  it('deletes a task idempotently through the service', async () => {
    const service = fakeService();
    const handlers = createResearchIpcHandlers(service as unknown as ResearchService);

    await expect(handlers['research.delete']({ id: 'task-1' })).resolves.toEqual({
      deleted: true,
    });
    expect(service.delete).toHaveBeenCalledWith('task-1');

    const missing = fakeService({ delete: vi.fn(() => false) });
    const missingHandlers = createResearchIpcHandlers(missing as unknown as ResearchService);
    await expect(missingHandlers['research.delete']({ id: 'task-1' })).resolves.toEqual({
      deleted: false,
    });
  });
});
