import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TaskMonitor, formatConfidenceLabel, formatRetryLabel } from './task-monitor';

describe('TaskMonitor', () => {
  it('shows retries, sources and confidence', () => {
    render(
      <TaskMonitor
        task={{
          id: 't1',
          status: 'partial',
          steps: [
            {
              id: 's1',
              name: 'collect etsy',
              status: 'completed',
              retryCount: 0,
              durationMs: 1200,
              sources: ['etsy'],
            },
            {
              id: 's2',
              name: 'collect temu',
              status: 'failed',
              retryCount: 2,
              errorCode: 'RATE_LIMITED',
              sources: ['temu'],
            },
          ],
          confidence: 0.72,
        }}
      />,
    );
    expect(screen.getByText('RATE_LIMITED')).toBeInTheDocument();
    expect(screen.getByText('2 retries')).toBeInTheDocument();
    expect(screen.getByText('72% confidence')).toBeInTheDocument();
    expect(screen.getByText('collect etsy')).toBeInTheDocument();
    expect(screen.getByText('collect temu')).toBeInTheDocument();
    expect(screen.getAllByText('etsy').length).toBeGreaterThan(0);
    expect(screen.getAllByText('temu').length).toBeGreaterThan(0);
    expect(screen.getByText('1.2 s')).toBeInTheDocument();
  });

  it('renders the task-level status, sources and confidence', () => {
    render(
      <TaskMonitor
        task={{
          id: 'task-42',
          status: 'running',
          retryCount: 1,
          durationMs: 65_000,
          sources: ['google-trends', 'reddit'],
          confidence: 0.5,
        }}
      />,
    );

    expect(screen.getByText('task-42')).toBeInTheDocument();
    expect(screen.getByText('running')).toBeInTheDocument();
    expect(screen.getByText('1 retry')).toBeInTheDocument();
    expect(screen.getByText('1m 5s')).toBeInTheDocument();
    expect(screen.getByText('google-trends')).toBeInTheDocument();
    expect(screen.getByText('reddit')).toBeInTheDocument();
    expect(screen.getByText('50% confidence')).toBeInTheDocument();
  });

  it('states honestly when no step records exist', () => {
    render(<TaskMonitor task={{ id: 't2', status: 'pending' }} />);

    expect(screen.getByText('No step records yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Task steps' })).not.toBeInTheDocument();
  });

  it('formats retry and confidence labels without inventing values', () => {
    expect(formatRetryLabel(0)).toBe('0 retries');
    expect(formatRetryLabel(1)).toBe('1 retry');
    expect(formatRetryLabel(2)).toBe('2 retries');
    expect(formatRetryLabel(undefined)).toBe('—');
    expect(formatConfidenceLabel(0.72)).toBe('72% confidence');
    expect(formatConfidenceLabel(72)).toBe('72% confidence');
    expect(formatConfidenceLabel(undefined)).toBe('—');
  });
});
