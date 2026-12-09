import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../i18n';
import { ApprovalCard } from './approval-card';
import type { AgentToolPart } from './transcript-items';

function renderEn(ui: ReactElement) {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

function pendingPart(): AgentToolPart {
  return {
    type: 'tool-open_listing',
    toolCallId: 'call-1',
    state: 'approval-requested',
    input: { listingId: '123' },
    approval: { id: 'a1', requestReason: 'Writes to the database' },
  } as unknown as AgentToolPart;
}

describe('ApprovalCard', () => {
  it('approves a pending call', async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();

    renderEn(<ApprovalCard part={pendingPart()} onApprovalResponse={onRespond} />);

    expect(screen.getByText('Writes to the database')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect(onRespond).toHaveBeenCalledWith({ id: 'a1', approved: true });
  });

  it('denies with an optional reason', async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();

    renderEn(<ApprovalCard part={pendingPart()} onApprovalResponse={onRespond} />);

    await user.click(screen.getByRole('button', { name: 'Deny' }));
    await user.type(screen.getByRole('textbox', { name: 'Reason (optional)' }), 'Too risky');
    await user.click(screen.getByRole('button', { name: 'Confirm deny' }));

    expect(onRespond).toHaveBeenCalledWith({ id: 'a1', approved: false, reason: 'Too risky' });
  });

  it('shows a terminal status after the decision', () => {
    const responded = {
      ...pendingPart(),
      state: 'approval-responded',
      approval: { id: 'a1', approved: true },
    } as unknown as AgentToolPart;

    renderEn(<ApprovalCard part={responded} onApprovalResponse={vi.fn()} />);

    // The brief expected "Approved"; the shipped `agent.tool.approval.granted`
    // copy is "Approval granted.", so assert the translated terminal copy.
    expect(screen.getByText('Approval granted.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('renders nothing for a tool that never asked', () => {
    const part = {
      type: 'tool-lookup',
      toolCallId: 'call-2',
      state: 'output-available',
      input: { query: 'mug' },
      output: { ok: true },
    } as unknown as AgentToolPart;

    const { container } = renderEn(<ApprovalCard part={part} onApprovalResponse={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
