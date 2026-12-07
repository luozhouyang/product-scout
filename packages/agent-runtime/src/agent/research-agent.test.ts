import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createToolApprovalPolicy } from '../safety/tool-approval.ts';
import { createResearchAgent } from './research-agent.ts';
import { FINAL_TOOL } from './stop-conditions.ts';

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function toolCall(toolName: string, toolCallId: string, input: string) {
  return {
    content: [{ type: 'tool-call' as const, toolCallId, toolName, input }],
    finishReason: { unified: 'tool-calls' as const, raw: undefined },
    usage,
    warnings: [],
  };
}

function textStep(text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    finishReason: { unified: 'stop' as const, raw: undefined },
    usage,
    warnings: [],
  };
}

const searchTool = {
  description: 'search',
  inputSchema: z.object({ query: z.string() }),
  execute: async () => ({ items: [] }),
};

describe('createResearchAgent', () => {
  it('executes a tool and then stops', async () => {
    const calls: unknown[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall('search_marketplace_products', 'call-1', '{"query":"wall art"}'),
        textStep('Found candidates.'),
      ],
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 4,
      tools: {
        search_marketplace_products: {
          description: 'search',
          inputSchema: z.object({ query: z.string() }),
          execute: async (input) => {
            calls.push(input);
            return { items: [] };
          },
        },
      },
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(calls).toEqual([{ query: 'wall art' }]);
    expect(result.text).toBe('Found candidates.');
    expect(result.steps.length).toBeGreaterThanOrEqual(2);
  });

  it('stops after one step when maxSteps is 1', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () =>
        toolCall('search_marketplace_products', 'call-1', '{"query":"wall art"}'),
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 1,
      tools: { search_marketplace_products: searchTool },
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(result.steps).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('clamps maxSteps below one to a single step', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () =>
        toolCall('search_marketplace_products', 'call-1', '{"query":"wall art"}'),
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 0,
      tools: { search_marketplace_products: searchTool },
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(result.steps).toHaveLength(1);
  });

  it('stops as soon as the final report tool is called', async () => {
    let finalCalls = 0;
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall(FINAL_TOOL, 'call-1', '{}'),
        toolCall('search_marketplace_products', 'call-2', '{"query":"more"}'),
      ],
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 10,
      tools: {
        [FINAL_TOOL]: {
          description: 'final report',
          inputSchema: z.unknown(),
          execute: async () => {
            finalCalls += 1;
            return { ok: true };
          },
        },
        search_marketplace_products: searchTool,
      },
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(finalCalls).toBe(1);
    expect(result.steps).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('stops when the token budget is reached', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () =>
        toolCall('search_marketplace_products', 'call-1', '{"query":"wall art"}'),
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 10,
      maxTokens: 1,
      tools: { search_marketplace_products: searchTool },
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(result.steps).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('stores the tool approval policy on the agent settings', () => {
    const policy = createToolApprovalPolicy(
      new Map([
        ['search_marketplace_products', { mutates: false }],
        ['generate_research_report', { mutates: true }],
      ]),
    );

    const agent = createResearchAgent({
      model: new MockLanguageModelV4(),
      instructions: 'research',
      tools: { search_marketplace_products: searchTool },
      toolApproval: policy,
    });

    expect(agent.settings.toolApproval).toBe(policy);
  });

  it('requests approval instead of executing a mutating tool', async () => {
    let executions = 0;
    const model = new MockLanguageModelV4({
      doGenerate: [toolCall('generate_research_report', 'call-1', '{}')],
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 4,
      tools: {
        generate_research_report: {
          description: 'generate report',
          inputSchema: z.object({}),
          execute: async () => {
            executions += 1;
            return { ok: true };
          },
        },
      },
      toolApproval: createToolApprovalPolicy(
        new Map([['generate_research_report', { mutates: true }]]),
      ),
    });

    const result = await agent.generate({ prompt: 'write the report' });

    expect(executions).toBe(0);
    expect(result.steps).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(1);

    const approvalRequests = result.content.filter((part) => part.type === 'tool-approval-request');
    expect(approvalRequests).toHaveLength(1);
    expect(approvalRequests[0]).toMatchObject({
      type: 'tool-approval-request',
      toolCall: {
        toolCallId: 'call-1',
        toolName: 'generate_research_report',
      },
    });
    expect(result.steps[0]?.content).toContainEqual(approvalRequests[0]);
  });

  it('executes a non-mutating tool under the same policy', async () => {
    const calls: unknown[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall('search_marketplace_products', 'call-1', '{"query":"wall art"}'),
        textStep('Found candidates.'),
      ],
    });

    const agent = createResearchAgent({
      model,
      instructions: 'research',
      maxSteps: 4,
      tools: {
        search_marketplace_products: {
          description: 'search',
          inputSchema: z.object({ query: z.string() }),
          execute: async (input) => {
            calls.push(input);
            return { items: [] };
          },
        },
      },
      toolApproval: createToolApprovalPolicy(
        new Map([
          ['search_marketplace_products', { mutates: false }],
          ['generate_research_report', { mutates: true }],
        ]),
      ),
    });

    const result = await agent.generate({ prompt: 'find wall art' });

    expect(calls).toEqual([{ query: 'wall art' }]);
    expect(result.text).toBe('Found candidates.');
    expect(result.content.some((part) => part.type === 'tool-approval-request')).toBe(false);
  });
});
