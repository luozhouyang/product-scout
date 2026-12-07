import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendInternalRequest: vi.fn(),
  onStateChanged: vi.fn(),
}));

vi.mock('../../messaging/internal', () => ({
  INTERNAL_MESSAGE_TYPE: 'pi.internal',
  sendInternalRequest: mocks.sendInternalRequest,
  onStateChanged: mocks.onStateChanged,
}));

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'extension-id' },
    tabs: { create: vi.fn() },
  },
}));

import { App } from './App';

function state(lastErrorCode: string | null) {
  return {
    connection: 'connected' as const,
    connectionError: null,
    extensionId: 'extension-id',
    tasks: [],
    activeTask: null,
    resultCount: 0,
    lastErrorCode,
  };
}

beforeEach(() => {
  mocks.sendInternalRequest.mockReset();
  mocks.onStateChanged.mockReset();
  mocks.onStateChanged.mockReturnValue(() => undefined);
  mocks.sendInternalRequest.mockResolvedValue({ ok: true, state: state('EXTRACTION_FAILED') });
});

describe('popup App', () => {
  it('shows the last persisted task error code', async () => {
    render(<App />);

    expect(await screen.findByText('EXTRACTION_FAILED')).toBeInTheDocument();
    expect(screen.getByText(/Last error code:/)).toBeInTheDocument();
  });

  it('does not render a stale error label when there is no error code', async () => {
    mocks.sendInternalRequest.mockResolvedValue({ ok: true, state: state(null) });

    render(<App />);

    expect(await screen.findByText(/No active task/)).toBeInTheDocument();
    expect(screen.queryByText(/Last error code:/)).not.toBeInTheDocument();
  });
});
