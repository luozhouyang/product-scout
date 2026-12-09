import { createDatabase } from '@product-scout/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SqliteTaskStore } from './sqlite-task-store.ts';

let handle: ReturnType<typeof createDatabase>;
let store: SqliteTaskStore;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
  store = new SqliteTaskStore(handle.db);
});

afterEach(() => {
  handle.close();
});

describe('SqliteTaskStore', () => {
  it('round-trips task and step JSON through the contracts boundary', () => {
    const task = store.createTask({
      id: 'task-1',
      name: 'Wall art research',
      input: {
        goal: 'find wall art opportunities',
        platforms: ['etsy', 'temu'],
        targetProfitMargin: 0.35,
        competitionPreference: 'low',
        timeRange: { from: '2026-01-01T00:00:00.000Z' },
      },
    });

    expect(task.status).toBe('pending');
    expect(task.input).toMatchObject({
      goal: 'find wall art opportunities',
      platforms: ['etsy', 'temu'],
      targetProfitMargin: 0.35,
      competitionPreference: 'low',
    });
    expect(task.platforms).toEqual(['etsy', 'temu']);

    const step = store.createStep({
      id: 'step-1',
      taskId: 'task-1',
      name: 'collect',
      input: { query: 'wall art', page: 2 },
    });

    store.updateStep('step-1', {
      status: 'running',
      startedAt: '2026-12-07T00:30:00.000Z',
    });
    store.updateStep('step-1', {
      status: 'completed',
      output: { listings: [{ id: 'l1' }], nested: { ok: true } },
      completedAt: '2026-12-07T01:00:00.000Z',
    });

    const reloaded = store.listSteps('task-1')[0];
    expect(step.input).toEqual({ query: 'wall art', page: 2 });
    expect(reloaded?.output).toEqual({ listings: [{ id: 'l1' }], nested: { ok: true } });
    expect(reloaded?.status).toBe('completed');
  });

  it('updates task fields and reads them back', () => {
    store.createTask({
      id: 'task-1',
      name: 'Research',
      input: { goal: 'goal', platforms: ['etsy'] },
    });

    store.updateTask('task-1', {
      status: 'running',
      progress: 0.5,
      startedAt: '2026-12-07T00:00:00.000Z',
    });

    expect(store.getTask('task-1')).toMatchObject({
      id: 'task-1',
      status: 'running',
      progress: 0.5,
      startedAt: '2026-12-07T00:00:00.000Z',
    });
    expect(store.getTask('missing')).toBeUndefined();
  });

  it('claims pending steps exactly once, oldest first', () => {
    store.createTask({
      id: 'task-1',
      name: 'Research',
      input: { goal: 'goal', platforms: ['etsy'] },
    });
    store.createStep({ id: 'step-1', taskId: 'task-1', name: 'first' });
    store.createStep({ id: 'step-2', taskId: 'task-1', name: 'second' });

    const first = store.claimNextStep('task-1');
    const second = store.claimNextStep('task-1');
    const third = store.claimNextStep('task-1');

    expect(first?.id).toBe('step-1');
    expect(first?.status).toBe('running');
    expect(second?.id).toBe('step-2');
    expect(third).toBeUndefined();
    expect(store.listSteps('task-1').map((step) => step.status)).toEqual(['running', 'running']);
  });

  it('lists non-terminal tasks as runnable in creation order', () => {
    const statuses = [
      ['pending-1', 'pending'],
      ['running-1', 'running'],
      ['waiting-1', 'waiting_for_browser'],
      ['paused-1', 'paused'],
      ['completed-1', 'completed'],
      ['failed-1', 'failed'],
    ] as const;

    statuses.forEach(([id, status], index) => {
      store.createTask({
        id,
        name: id,
        status,
        input: { goal: 'goal', platforms: ['etsy'] },
        createdAt: `2026-12-07T00:00:0${index}.000Z`,
      });
    });

    expect(store.listRunnableTasks().map((task) => task.id)).toEqual([
      'pending-1',
      'running-1',
      'waiting-1',
      'paused-1',
    ]);
  });

  it('enforces XState transitions when statuses are written', () => {
    store.createTask({
      id: 'task-1',
      name: 'Research',
      status: 'completed',
      input: { goal: 'goal', platforms: ['etsy'] },
    });
    store.createStep({
      id: 'step-1',
      taskId: 'task-1',
      name: 'collect',
      status: 'completed',
    });

    expect(() => store.updateTask('task-1', { status: 'running' })).toThrow(
      'Invalid task transition',
    );
    expect(() => store.updateStep('step-1', { status: 'running' })).toThrow(
      'Invalid task transition',
    );
    expect(store.getTask('task-1')?.status).toBe('completed');
    expect(store.listSteps('task-1')[0]?.status).toBe('completed');
  });

  it('does not claim steps belonging to terminal tasks', () => {
    for (const [id, status] of [
      ['completed-1', 'completed'],
      ['cancelled-1', 'cancelled'],
      ['failed-1', 'failed'],
      ['partial-1', 'partial'],
    ] as const) {
      store.createTask({
        id,
        name: id,
        status,
        input: { goal: 'goal', platforms: ['etsy'] },
      });
      store.createStep({ id: `${id}-step`, taskId: id, name: 'collect' });
    }

    expect(store.claimNextStep()).toBeUndefined();
  });

  it('creates a task and its steps in one transaction', () => {
    const task = store.createTaskWithSteps(
      {
        id: 'quick-1',
        name: 'Quick collect',
        status: 'running',
        input: { goal: 'Quick collect', platforms: ['etsy'] },
        platforms: ['etsy'],
      },
      [
        { id: 'step-collect', taskId: 'quick-1', name: 'collect_marketplace:etsy' },
        { id: 'step-normalize', taskId: 'quick-1', name: 'normalize' },
        { id: 'step-persist', taskId: 'quick-1', name: 'persist' },
      ],
    );

    expect(task.id).toBe('quick-1');
    expect(store.listSteps('quick-1')).toHaveLength(3);
  });

  it('rolls back the task when a step insert fails', () => {
    expect(() =>
      store.createTaskWithSteps(
        {
          id: 'quick-2',
          name: 'Quick collect',
          input: { goal: 'Quick collect', platforms: ['etsy'] },
          platforms: ['etsy'],
        },
        [
          { id: 'duplicate-step', taskId: 'quick-2', name: 'collect' },
          { id: 'duplicate-step', taskId: 'quick-2', name: 'normalize' },
        ],
      ),
    ).toThrow();

    expect(store.getTask('quick-2')).toBeUndefined();
  });

  it('pages runnable tasks with limit and offset', () => {
    for (let index = 0; index < 5; index += 1) {
      store.createTask({
        id: `task-${index}`,
        name: `task-${index}`,
        input: { goal: 'goal', platforms: ['etsy'] },
        createdAt: `2026-12-07T00:00:0${index}.000Z`,
      });
    }

    expect(store.listRunnableTasks(2, 0).map((task) => task.id)).toEqual(['task-0', 'task-1']);
    expect(store.listRunnableTasks(2, 2).map((task) => task.id)).toEqual(['task-2', 'task-3']);
    expect(store.listRunnableTasks(Number.NaN, Number.NaN)).toHaveLength(5);
  });
});
