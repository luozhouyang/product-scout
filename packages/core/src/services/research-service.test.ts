import type { ResearchRepository } from '@product-intelligence/database';
import type { ResearchTask } from '@product-intelligence/contracts';
import type { TaskStore } from '@product-intelligence/task-engine';
import { describe, expect, it, vi } from 'vitest';

import type { CollectionService } from './collection-service.ts';
import { ResearchService } from './research-service.ts';

const TASK: ResearchTask = {
  id: 'task-1',
  name: 'wall art',
  status: 'pending',
  input: { goal: 'wall art', platforms: ['etsy'] },
  platforms: ['etsy'],
  progress: 0,
  createdAt: '2026-12-07T00:00:00.000Z',
};

function createService(
  overrides: {
    getTask?: TaskStore['getTask'];
    updateTask?: TaskStore['updateTask'];
    deleteTask?: ResearchRepository['deleteTask'];
  } = {},
) {
  let current: ResearchTask | undefined = TASK;
  const getTask = vi.fn(
    overrides.getTask ?? ((id: string) => (current?.id === id ? current : undefined)),
  );
  const updateTask = vi.fn(
    overrides.updateTask ??
      ((id: string, patch: { name?: string }) => {
        if (current !== undefined && current.id === id && patch.name !== undefined) {
          current = { ...current, name: patch.name };
        }
      }),
  );
  const deleteTask = vi.fn(
    overrides.deleteTask ??
      ((id: string) => {
        const existed = current?.id === id;
        if (existed) {
          current = undefined;
        }
        return existed;
      }),
  );

  const service = new ResearchService({
    tasks: { getTask, updateTask } as unknown as TaskStore,
    research: { deleteTask } as unknown as ResearchRepository,
    collection: {} as unknown as CollectionService,
  });

  return { service, getTask, updateTask, deleteTask };
}

describe('ResearchService crud', () => {
  it('renames an existing task and returns the stored row', () => {
    const { service, updateTask } = createService();

    expect(service.update('task-1', '  renamed  ')).toEqual({ ...TASK, name: 'renamed' });
    expect(updateTask).toHaveBeenCalledWith('task-1', { name: 'renamed' });
  });

  it('returns undefined for a missing task or a blank name', () => {
    const { service, updateTask } = createService();

    expect(service.update('missing', 'renamed')).toBeUndefined();
    expect(service.update('task-1', '   ')).toBeUndefined();
    expect(updateTask).not.toHaveBeenCalled();
  });

  it('deletes a task through the repository', () => {
    const { service, deleteTask } = createService();

    expect(service.delete('task-1')).toBe(true);
    expect(deleteTask).toHaveBeenCalledWith('task-1');
  });
});
