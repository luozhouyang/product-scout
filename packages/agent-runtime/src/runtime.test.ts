import type { AgentEvent, AgentPlan } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentExecutor } from './executor/task-executor.ts';
import { SessionMemory } from './memory/session-memory.ts';
import { ResearchPlanner } from './planner/research-planner.ts';
import { AgentRuntime, type PlanExecutorPort } from './runtime.ts';

function planFor(goal: string): AgentPlan {
  return {
    id: 'plan-1',
    goal,
    steps: [
      {
        id: 'step-1',
        name: 'Search',
        tool: 'search_marketplace_products',
        input: { query: 'botanical' },
        dependsOn: [],
      },
    ],
    createdAt: '2026-12-07T00:00:00.000Z',
  };
}

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const collected: AgentEvent[] = [];
  for await (const event of events) {
    collected.push(event);
  }
  return collected;
}

function narrationProvider() {
  async function* narration() {
    yield { type: 'text.delta' as const, delta: 'Found ' };
    yield { type: 'text.delta' as const, delta: 'one niche.' };
    yield {
      type: 'done' as const,
      text: 'Found one niche.',
      usage: { inputTokens: 5, outputTokens: 5 },
    };
  }

  return {
    generate: vi.fn(() => Promise.reject(new Error('unused'))),
    stream: vi.fn().mockReturnValue(narration()),
    supportsTools: true,
  };
}

describe('AgentRuntime', () => {
  it('plans, executes, narrates and persists a session', async () => {
    const plannerProvider = {
      generate: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          steps: [{ tool: 'search_marketplace_products', input: { query: 'botanical' } }],
        }),
        model: 'test-model',
        usage: { inputTokens: 10, outputTokens: 10 },
      }),
    };
    const planner = new ResearchPlanner({
      provider: plannerProvider,
      allowedTools: ['search_marketplace_products'],
    });
    const executor = new AgentExecutor({
      provider: narrationProvider(),
      narrate: true,
      retries: 0,
    });
    const memory = new SessionMemory();
    const tools = { call: vi.fn().mockResolvedValue({ items: [{ id: 'listing-1' }] }) };
    const runtime = new AgentRuntime({ planner, executor, memory, tools });

    const events = await collect(
      runtime.run('find botanical niches', { context: { platform: 'etsy' } }),
    );

    expect(events.map((event) => event.type)).toEqual([
      'plan.created',
      'tool.called',
      'tool.result',
      'message.delta',
      'message.delta',
      'completed',
    ]);

    const sessions = await memory.listSessions();
    expect(sessions).toHaveLength(1);
    const session = sessions[0];
    expect(session?.status).toBe('completed');

    const messages = await memory.listMessages(session!.id);
    expect(messages.map((message) => message.role)).toEqual(
      expect.arrayContaining(['user', 'system', 'tool', 'assistant']),
    );
    expect(messages.at(-1)?.content).toBe('Found one niche.');

    const toolCalls = await memory.listToolCalls(session!.id);
    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({
      tool: 'search_marketplace_products',
      status: 'succeeded',
      output: { items: [{ id: 'listing-1' }] },
    });
    expect(await runtime.resumeSession(session!.id)).toMatchObject({
      session: { id: session!.id, status: 'completed' },
    });
  });

  it('fails the session when planning fails', async () => {
    const planner = {
      createPlan: vi.fn().mockRejectedValue(new AppError('AGENT_ERROR', 'plan rejected')),
      lastUsage: undefined,
    };
    const run = vi.fn();
    const executor: PlanExecutorPort = { run };
    const memory = new SessionMemory();
    const runtime = new AgentRuntime({ planner, executor, memory, tools: { call: vi.fn() } });

    const events = await collect(runtime.run('impossible goal'));

    expect(events.at(-1)?.type).toBe('failed');
    const sessions = await memory.listSessions();
    expect(sessions[0]?.status).toBe('failed');
    expect(run).not.toHaveBeenCalled();
  });

  it('fails when the executor ends without a terminal event', async () => {
    const planner = {
      createPlan: vi.fn().mockResolvedValue(planFor('goal')),
      lastUsage: undefined,
    };
    const executor: PlanExecutorPort = {
      run: vi.fn().mockReturnValue(
        (async function* nonTerminal() {
          yield { type: 'plan.created' as const, sessionId: 'ignored', plan: planFor('goal') };
        })(),
      ),
    };
    const memory = new SessionMemory();
    const runtime = new AgentRuntime({ planner, executor, memory, tools: { call: vi.fn() } });

    const events = await collect(runtime.run('goal'));

    expect(events.map((event) => event.type)).toEqual(['plan.created', 'failed']);
    expect(events.at(-1)).toMatchObject({
      type: 'failed',
      error: expect.stringContaining('without a terminal event'),
    });
    const sessions = await memory.listSessions();
    expect(sessions[0]?.status).toBe('failed');
  });

  it('cancels before planning when the signal is already aborted', async () => {
    const planner = { createPlan: vi.fn(), lastUsage: undefined };
    const executor: PlanExecutorPort = { run: vi.fn() };
    const memory = new SessionMemory();
    const runtime = new AgentRuntime({ planner, executor, memory, tools: { call: vi.fn() } });
    const controller = new AbortController();
    controller.abort();

    const events = await collect(runtime.run('goal', { signal: controller.signal }));

    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('cancelled');
    expect(planner.createPlan).not.toHaveBeenCalled();
    const sessions = await memory.listSessions();
    expect(sessions[0]?.status).toBe('cancelled');
  });

  it('rejects an empty goal without creating a session', async () => {
    const memory = new SessionMemory();
    const runtime = new AgentRuntime({
      planner: { createPlan: vi.fn(), lastUsage: undefined },
      executor: { run: vi.fn() },
      memory,
      tools: { call: vi.fn() },
    });

    const events = await collect(runtime.run('   '));

    expect(events[0]?.type).toBe('failed');
    expect(await memory.listSessions()).toHaveLength(0);
  });

  it('passes its budgets to the executor', async () => {
    const planner = {
      createPlan: vi.fn().mockResolvedValue(planFor('goal')),
      lastUsage: undefined,
    };
    const run = vi.fn().mockReturnValue(
      (async function* fail() {
        yield { type: 'failed' as const, sessionId: 'session-1', error: 'budget' };
      })(),
    );
    const executor: PlanExecutorPort = { run };
    const memory = new SessionMemory();
    const runtime = new AgentRuntime({
      planner,
      executor,
      memory,
      tools: { call: vi.fn() },
      maxSteps: 3,
      maxToolCalls: 4,
      maxTokens: 500,
    });

    await collect(runtime.run('goal'));

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ goal: 'goal' }),
      expect.anything(),
      expect.objectContaining({ maxSteps: 3, maxToolCalls: 4, maxTokens: 500 }),
    );
  });
});
