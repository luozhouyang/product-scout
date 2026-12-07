import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { defineTool, ToolRegistry } from './tool-registry.ts';

describe('ToolRegistry', () => {
  it('rejects an unregistered tool with AGENT_ERROR', async () => {
    const registry = new ToolRegistry();
    await expect(registry.call('drop_database', {}, {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
    });
  });

  it('requires confirmation for mutating tools', async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: 'create_research_task',
      description: 'Create a research task',
      mutates: true,
      input: {} as never,
      output: {} as never,
      handler: vi.fn(),
    });
    await expect(
      registry.call('create_research_task', {}, { confirmed: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('validates input schemas before calling the handler', async () => {
    const handler = vi.fn();
    const registry = new ToolRegistry();
    registry.register(
      defineTool({
        name: 'echo',
        description: 'Echo a query',
        mutates: false,
        input: z.object({ query: z.string().min(1) }),
        output: z.object({ echoed: z.string() }),
        handler,
      }),
    );

    await expect(registry.call('echo', { query: '' }, {})).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('executes a registered tool and validates its output', async () => {
    const registry = new ToolRegistry();
    registry.register(
      defineTool({
        name: 'echo',
        description: 'Echo a query',
        mutates: false,
        input: z.object({ query: z.string() }),
        output: z.object({ echoed: z.string() }),
        handler: (input) => ({ echoed: input.query }),
      }),
    );

    await expect(registry.call('echo', { query: 'wall art' }, {})).resolves.toEqual({
      echoed: 'wall art',
    });
  });

  it('times out a slow call with a sanitized AGENT_ERROR', async () => {
    const registry = new ToolRegistry();
    registry.register(
      defineTool({
        name: 'slow',
        description: 'Never resolves',
        mutates: false,
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        timeoutMs: 5,
        handler: () => new Promise(() => undefined),
      }),
    );

    await expect(registry.call('slow', {}, {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
      message: expect.stringContaining('timed out'),
    });
  });

  it('honours an abort signal with TASK_CANCELLED', async () => {
    const registry = new ToolRegistry();
    registry.register(
      defineTool({
        name: 'slow',
        description: 'Never resolves',
        mutates: false,
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        handler: () => new Promise(() => undefined),
      }),
    );
    const controller = new AbortController();
    const pending = registry.call('slow', {}, { signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: 'TASK_CANCELLED' });
  });

  it('sanitizes unexpected errors', async () => {
    const registry = new ToolRegistry();
    registry.register(
      defineTool({
        name: 'leaky',
        description: 'Throws a provider error',
        mutates: false,
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        handler: () => {
          throw new Error('provider key sk-secret');
        },
      }),
    );

    await expect(registry.call('leaky', {}, {})).rejects.toMatchObject({
      code: 'AGENT_ERROR',
      message: 'Tool "leaky" failed',
    });
  });

  it('rejects duplicate tool names', () => {
    const registry = new ToolRegistry();
    const definition = defineTool({
      name: 'dup',
      description: 'Duplicate',
      mutates: false,
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      handler: () => ({ ok: true }),
    });
    registry.register(definition);
    expect(() => registry.register(definition)).toThrow(/already registered/);
  });
});
