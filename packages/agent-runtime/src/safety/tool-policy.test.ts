import { describe, expect, it } from 'vitest';

import { HIGH_RISK_TOOLS, ToolPolicy, assertToolAllowed, isHighRiskTool } from './tool-policy.ts';

describe('ToolPolicy', () => {
  it('allows a known low-risk tool', () => {
    expect(() =>
      assertToolAllowed('search_marketplace_products', {
        allowedTools: ['search_marketplace_products'],
      }),
    ).not.toThrow();
  });

  it('denies an unknown tool', () => {
    expect(() =>
      assertToolAllowed('delete_everything', {
        allowedTools: ['search_marketplace_products'],
      }),
    ).toThrow(/unknown tool/i);

    expect(() => assertToolAllowed('delete_everything')).toThrow(/unknown tool/i);
  });

  it('denies every registered high-risk tool without confirmation', () => {
    for (const tool of HIGH_RISK_TOOLS) {
      expect(() => assertToolAllowed(tool, { allowedTools: HIGH_RISK_TOOLS })).toThrow(/confirm/i);
    }
  });

  it('allows a high-risk tool once the application confirms it', () => {
    expect(() =>
      assertToolAllowed('create_research_task', {
        confirmed: true,
        confirmationSource: 'user',
      }),
    ).not.toThrow();
  });

  it('never trusts confirmation that came from model input alone', () => {
    expect(() =>
      assertToolAllowed('create_research_task', {
        confirmed: true,
        origin: 'model',
      }),
    ).toThrow(/confirm/i);

    expect(() =>
      assertToolAllowed('create_research_task', {
        confirmed: true,
        origin: 'model',
        confirmationSource: 'user',
      }),
    ).not.toThrow();
  });

  it('uses AGENT_ERROR for policy denials', () => {
    try {
      assertToolAllowed('delete_data', { allowedTools: ['delete_data'] });
      throw new Error('expected denial');
    } catch (error) {
      expect(error).toMatchObject({ code: 'AGENT_ERROR' });
    }
  });

  it('classifies high-risk tool names and supports an instance policy', () => {
    expect(isHighRiskTool('create_research_task')).toBe(true);
    expect(isHighRiskTool('export_research_report')).toBe(true);
    expect(isHighRiskTool('search_marketplace_products')).toBe(false);

    const policy = new ToolPolicy({
      knownTools: ['search_marketplace_products', 'create_research_task'],
    });
    expect(() => policy.assertAllowed('search_marketplace_products')).not.toThrow();
    expect(() => policy.assertAllowed('create_research_task')).toThrow(/confirm/i);
    expect(() => ToolPolicy.assertAllowed('create_research_task')).toThrow(/confirm/i);
  });
});
