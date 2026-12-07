import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ErrorBoundary, buildErrorDiagnostics } from './error-boundary';

const writeText = vi.fn<(text: string) => Promise<void>>();

function BrokenPage(): never {
  throw Object.assign(new Error('secret token from page content'), {
    code: 'EXTRACTION_FAILED',
  });
}

beforeEach(() => {
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('shows a stable error code but never the raw error message', () => {
    render(
      <ErrorBoundary resetKey="/research/running">
        <BrokenPage />
      </ErrorBoundary>,
    );

    expect(screen.getByText('EXTRACTION_FAILED')).toBeInTheDocument();
    expect(screen.queryByText(/secret token from page content/)).not.toBeInTheDocument();
  });

  it('copies redacted diagnostics containing the code and route only', async () => {
    render(
      <ErrorBoundary resetKey="/research/running">
        <BrokenPage />
      </ErrorBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));

    expect(writeText).toHaveBeenCalledTimes(1);
    const diagnostics = JSON.parse(writeText.mock.calls[0]?.[0] ?? '{}') as Record<string, unknown>;
    expect(diagnostics).toMatchObject({
      code: 'EXTRACTION_FAILED',
      route: '/research/running',
    });
    expect(JSON.stringify(diagnostics)).not.toContain('secret token');
    expect(JSON.stringify(diagnostics)).not.toContain('stack');
    expect(await screen.findByText('Diagnostics copied.')).toBeInTheDocument();
  });

  it('builds an unknown-error fallback without leaking internals', () => {
    const diagnostics = JSON.parse(
      buildErrorDiagnostics('a raw crash value', {
        route: '/dashboard',
        now: new Date('2026-12-07T00:00:00.000Z'),
      }),
    ) as Record<string, unknown>;

    expect(diagnostics).toEqual({
      code: 'RENDER_ERROR',
      name: 'Error',
      route: '/dashboard',
      timestamp: '2026-12-07T00:00:00.000Z',
    });
    expect(JSON.stringify(diagnostics)).not.toContain('raw crash value');
  });

  it('clears the error when resetKey changes', async () => {
    let shouldThrow = true;
    function MaybeBroken(): ReactNode {
      if (shouldThrow) {
        throw Object.assign(new Error('route failed'), { code: 'ROUTE_FAILED' });
      }
      return <p>Recovered page</p>;
    }

    const { rerender } = render(
      <ErrorBoundary resetKey="/research/running">
        <MaybeBroken />
      </ErrorBoundary>,
    );
    expect(screen.getByText('ROUTE_FAILED')).toBeInTheDocument();

    shouldThrow = false;
    rerender(
      <ErrorBoundary resetKey="/research/history">
        <MaybeBroken />
      </ErrorBoundary>,
    );

    expect(await screen.findByText('Recovered page')).toBeInTheDocument();
  });
});
