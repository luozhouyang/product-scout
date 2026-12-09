import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceTitle,
} from './trace';

describe('Trace', () => {
  it('renders a collapsible row closed by default and opens on click', async () => {
    const user = userEvent.setup();

    render(
      <Trace>
        <TraceCollapsible>
          <TraceCollapsibleTrigger>
            <TraceLine>
              <TraceTitle>Ran pnpm install</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>installed</TraceCollapsibleContent>
        </TraceCollapsible>
      </Trace>,
    );

    const trigger = screen.getByRole('button', { name: 'Ran pnpm install' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('installed')).toBeNull();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('installed')).toBeVisible();
  });

  it('reflects the running status on the line', () => {
    render(
      <Trace>
        <TraceLine status="running">
          <TraceTitle>Searching Etsy</TraceTitle>
        </TraceLine>
      </Trace>,
    );

    expect(screen.getByText('Searching Etsy').closest('[data-slot="trace-line"]')).toHaveAttribute(
      'data-status',
      'running',
    );
  });
});
