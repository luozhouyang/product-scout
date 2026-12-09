import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../i18n';
import { ThinkingGroup } from './thinking-group';
import type { ThinkingPart } from './transcript-items';

function renderEn(ui: ReactElement) {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

function reasoning(id: string, text = 'considering options'): ThinkingPart {
  return { type: 'reasoning', id, text } as ThinkingPart;
}

function tool(toolCallId: string, state = 'output-available'): ThinkingPart {
  return {
    type: 'tool-lookup',
    toolCallId,
    state,
    input: { query: 'mug' },
    output: state === 'output-available' ? { ok: true } : undefined,
    // A real `approval-requested` part always carries the approval request;
    // `ApprovalCard` reads its id and optional reason.
    ...(state === 'approval-requested' ? { approval: { id: 'a1' } } : {}),
  } as unknown as ThinkingPart;
}

describe('ThinkingGroup', () => {
  it('summarizes a finished run and starts collapsed', () => {
    renderEn(<ThinkingGroup parts={[reasoning('r1'), tool('c1')]} />);

    expect(screen.getByText('Researched · 2 steps')).toBeInTheDocument();
    expect(screen.queryByText('considering options')).toBeNull();
  });

  it('opens while a step is running', () => {
    renderEn(<ThinkingGroup parts={[reasoning('r1'), tool('c1', 'input-available')]} />);

    expect(screen.getByText('Researching · 2 steps')).toBeInTheDocument();
    // The reasoning preview and the expanded body both show the text; assert
    // that at least one copy is rendered and visible.
    expect(screen.getAllByText('considering options')[0]).toBeVisible();
  });

  it('reports failures in the summary', () => {
    renderEn(
      <ThinkingGroup parts={[reasoning('r1'), tool('c1', 'output-error')]} />,
    );

    expect(screen.getByText('Researched · 2 steps · 1 failed')).toBeInTheDocument();
  });

  it('forces open while an approval is pending', () => {
    renderEn(
      <ThinkingGroup
        parts={[reasoning('r1'), tool('c1', 'approval-requested')]}
        onApprovalResponse={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Approve' })).toBeVisible();
  });
});
