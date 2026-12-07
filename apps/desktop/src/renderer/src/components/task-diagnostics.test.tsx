import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TaskDiagnostics, formatConfidence, formatDuration } from './task-diagnostics';

describe('TaskDiagnostics', () => {
  it('renders every §18.3 task field and per-step observability field', () => {
    render(
      <TaskDiagnostics
        task={{
          taskId: 'task-1',
          currentStep: 'verify results',
          durationMs: 65_000,
          inputCount: 120,
          outputCount: 80,
          sources: ['etsy search', 'etsy listing'],
          failureReason: 'CONNECTOR_UNAVAILABLE',
          retryCount: 7,
          confidence: 0.82,
          steps: [
            {
              id: 'step-1',
              name: 'open search page',
              status: 'completed',
              durationMs: 1_500,
              inputCount: 1,
              outputCount: 1,
              source: 'etsy search',
              retryCount: 0,
              confidence: 1,
            },
            {
              id: 'step-2',
              name: 'extract listings',
              status: 'failed',
              durationMs: 900,
              inputCount: 12,
              outputCount: 0,
              source: 'etsy listing',
              errorCode: 'EXTRACTION_FAILED',
              retryCount: 2,
              confidence: 0.4,
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('verify results')).toBeInTheDocument();
    expect(screen.getByText('1m 5s')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(screen.getByText('etsy search, etsy listing')).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('CONNECTOR_UNAVAILABLE')).toBeInTheDocument();
    expect(screen.getByText('extract listings')).toBeInTheDocument();
    expect(screen.getByText('EXTRACTION_FAILED')).toBeInTheDocument();
    expect(screen.getByText('1.5 s')).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('shows honest placeholders instead of inventing missing values', () => {
    render(<TaskDiagnostics task={{ taskId: 'task-2' }} />);

    expect(screen.getByText('No step records yet.')).toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });
});

describe('diagnostics formatters', () => {
  it('formats durations and confidence without guessing', () => {
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(250)).toBe('250 ms');
    expect(formatDuration(1_250)).toBe('1.3 s');
    expect(formatConfidence(undefined)).toBe('—');
    expect(formatConfidence(0.5)).toBe('50%');
    expect(formatConfidence(75)).toBe('75%');
  });
});
