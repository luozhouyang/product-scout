import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CriticCard } from './critic-card.tsx';
import { ContractRefusalCard } from './contract-refusal-card.tsx';
import { ResearchContextCard } from './research-context-card.tsx';

describe('research cards', () => {
  it('shows coverage, unknowns and gaps', () => {
    render(
      <ResearchContextCard
        context={{
          research: {
            id: 'r1',
            objective: 'wall art',
            markets: [],
            platforms: [],
            constraints: {},
            status: 'open',
            createdAt: '2026-12-10T00:00:00.000Z',
          },
          coverage: { listings: 30, priced: 0.8, sellers: 5, observationPoints: 1, reviews: 0 },
          unknowns: ['growth', 'customer_segments'],
          gaps: [{ code: 'low_price_coverage', blocks: ['profit'], message: 'Only 80% priced' }],
          artifacts: [],
          notes: [],
          budget: { toolCalls: 2, collections: 1, elapsedMs: 1000 },
        }}
      />,
    );
    expect(screen.getByText(/30 条/)).toBeInTheDocument();
    expect(screen.getByText('growth')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '补这个' })).toBeInTheDocument();
  });

  it('offers both contract actions', () => {
    const onContinue = vi.fn();
    const onPublish = vi.fn();
    render(
      <ContractRefusalCard
        findings={[{ code: 'stale_artifact', severity: 'error', message: 'stale' }]}
        onContinue={onContinue}
        onPublishInconclusive={onPublish}
      />,
    );
    expect(screen.getByRole('button', { name: '继续补证据' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '按现有证据出结论' })).toBeInTheDocument();
  });

  it('lists critic findings', () => {
    render(
      <CriticCard
        findings={[{ code: 'no_trend_points', severity: 'warning', message: 'one point' }]}
        onAskAgent={vi.fn()}
      />,
    );
    expect(screen.getByText('no_trend_points')).toBeInTheDocument();
  });
});
