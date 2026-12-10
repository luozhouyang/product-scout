import { AppError } from '@product-scout/shared';
import { describe, expect, it } from 'vitest';

import { scopeRuns } from '../scoped-runs.ts';
import { createFakeRuns, createFakeServices, testCreatedTask } from '../testing.ts';
import { createToolRegistry } from './index.ts';

describe('research run tools', () => {
  it('starts a research and returns both ids', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    const result = (await registry.call(
      'start_research',
      { goal: 'wall art', platforms: ['etsy'], markets: ['US'] },
      { confirmed: true },
    )) as { status: string; researchId: string; taskId: string };
    expect(result.status).toBe('ok');
    expect(result.researchId).toBe('r1');
    expect(result.taskId).toBe('t1');
  });

  it('returns context gaps as structured affordances', async () => {
    const registry = createToolRegistry(createFakeServices());
    const result = (await registry.call('get_research_context', { researchId: 'r1' }, {})) as {
      status: string;
      gaps: Array<{ next?: { tool: string } }>;
      coverage: { listings: number };
    };
    expect(result.status).toBe('ok');
    expect(result.coverage.listings).toBe(1);
  });

  it('appends a note without requiring confirmation', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    await registry.call(
      'note_finding',
      {
        researchId: 'r1',
        kind: 'hypothesis',
        content: 'price gap above $30',
      },
      {},
    );
    expect(services.runs.notes).toHaveLength(1);
  });

  it('refuses publish when the contract fails', async () => {
    const services = createFakeServices();
    const registry = createToolRegistry(services);
    const result = (await registry.call('finalize_research', { researchId: 'r1' }, {})) as {
      status: string;
      warnings: string[];
    };
    expect(result.status).toBe('unsupported');
    expect(result.warnings.join(' ')).toContain('CONTRACT_REFUSED');
  });

  it('maps a missing research run to RESEARCH_NOT_FOUND', async () => {
    const runs = createFakeRuns();
    const services = createFakeServices({
      runs: {
        ...runs,
        getContext: () => {
          throw new AppError('INVALID_INPUT', 'research run not found: missing');
        },
      },
    });
    const registry = createToolRegistry(services);

    await expect(
      registry.call('get_research_context', { researchId: 'missing' }, {}),
    ).rejects.toMatchObject({ code: 'RESEARCH_NOT_FOUND' });
  });

  it('refuses a run owned by another session with RESEARCH_FORBIDDEN', async () => {
    // The fake run belongs to sess-1; this scope runs as sess-2.
    const services = {
      ...createFakeServices(),
      runs: scopeRuns(createFakeRuns(), 'sess-2'),
    };
    const registry = createToolRegistry(services);

    await expect(
      registry.call('get_research_context', { researchId: 'r1' }, {}),
    ).rejects.toMatchObject({ code: 'RESEARCH_FORBIDDEN' });
  });

  it('updates the run objective for an objective note', async () => {
    const services = createFakeServices();
    const objectiveCalls: Array<[string, string]> = [];
    // eslint-disable-next-line typescript/unbound-method -- fake service methods are plain arrows
    const originalUpdateObjective = services.runs.updateObjective;
    services.runs.updateObjective = (researchId, objective) => {
      objectiveCalls.push([researchId, objective]);
      return originalUpdateObjective(researchId, objective);
    };
    const registry = createToolRegistry(services);

    const result = (await registry.call(
      'note_finding',
      { researchId: 'r1', kind: 'objective', content: 'garden wall art' },
      {},
    )) as {
      status: string;
      note?: { kind: string; content: string };
      research?: { objective: string };
    };

    expect(objectiveCalls).toEqual([['r1', 'garden wall art']]);
    expect(result.status).toBe('ok');
    expect(result.note).toMatchObject({ kind: 'objective', content: 'garden wall art' });
    expect(result.research?.objective).toBe('garden wall art');
  });

  it('cancels the latest linked task, not an older completed one', async () => {
    const services = createFakeServices();
    services.runs.taskIds.push('t-old', 't-new');
    const cancelled: string[] = [];
    services.research.cancel = async (taskId) => {
      cancelled.push(taskId);
      return { ...testCreatedTask, id: taskId, status: 'cancelled' };
    };
    const registry = createToolRegistry(services);

    const result = (await registry.call(
      'cancel_research',
      { researchId: 'r1' },
      { confirmed: true },
    )) as { status: string; taskId?: string };

    expect(cancelled).toEqual(['t-new']);
    expect(result).toMatchObject({ status: 'ok', taskId: 't-new' });
  });

  it('stamps the session id on a new run and reuses it afterwards', () => {
    const runs = createFakeRuns();
    let stored: ReturnType<typeof runs.create> | undefined;
    // eslint-disable-next-line typescript/unbound-method -- fake service methods are plain arrows
    const originalCreate = runs.create;
    runs.create = (input) => {
      const run = originalCreate(input);
      stored = run;
      return run;
    };
    runs.getBySession = () => stored;
    const scoped = scopeRuns(runs, 'sess-new');

    const first = scoped.create({ objective: 'wall art', platforms: ['etsy'] });
    const second = scoped.create({ objective: 'renamed', platforms: ['etsy'] });

    expect(first.sessionId).toBe('sess-new');
    expect(second).toBe(first);
    expect(second.objective).toBe('wall art');
  });

  it('reuses an existing scoped run and starts its missing task', async () => {
    const runs = createFakeRuns();
    let createCalls = 0;
    // eslint-disable-next-line typescript/unbound-method -- fake service methods are plain arrows
    const originalCreate = runs.create;
    runs.create = (input) => {
      createCalls += 1;
      return originalCreate(input);
    };
    const services = {
      ...createFakeServices(),
      runs: scopeRuns(runs, 'sess-1'),
    };
    const registry = createToolRegistry(services);

    const result = (await registry.call(
      'start_research',
      { goal: 'wall art', platforms: ['etsy'], markets: ['US'] },
      { confirmed: true },
    )) as { status: string; researchId: string; taskId: string };

    // getBySession already returns the fake run, so create is never called and
    // the first start still dispatches the task the run was missing.
    expect(createCalls).toBe(0);
    expect(result).toMatchObject({ status: 'ok', researchId: 'r1', taskId: 't1' });
    expect(runs.taskIds).toEqual(['t1']);
  });

  it('inventories 33 tools', () => {
    const registry = createToolRegistry(createFakeServices());
    expect(registry.names).toHaveLength(33);
    expect(new Set(registry.names).size).toBe(33);
  });
});
