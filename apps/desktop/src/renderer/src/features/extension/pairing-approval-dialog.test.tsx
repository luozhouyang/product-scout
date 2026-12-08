import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PairingApprovalDialog } from './pairing-approval-dialog';

const { onMock, invokeMock } = vi.hoisted(() => ({
  onMock: vi.fn(),
  invokeMock: vi.fn(),
}));

let capturedListener: ((payload: unknown) => void) | undefined;

beforeEach(() => {
  onMock.mockReset();
  invokeMock.mockReset();
  capturedListener = undefined;
  onMock.mockImplementation((_event: string, listener: (payload: unknown) => void) => {
    capturedListener = listener;
    return vi.fn();
  });
  invokeMock.mockResolvedValue({ ok: true });
  window.productIntelligence = {
    on: onMock,
    invoke: invokeMock,
  } as unknown as Window['productIntelligence'];
});

const EXTENSION_ID = 'a'.repeat(32);

const REQUEST = {
  requestId: 'request-1',
  extensionId: EXTENSION_ID,
  extensionVersion: '0.1.0',
  requestedAt: '2026-12-08T00:00:00.000Z',
};

function emit(payload: unknown): void {
  act(() => {
    capturedListener?.(payload);
  });
}

describe('PairingApprovalDialog', () => {
  it('approves the pairing request with its id', async () => {
    render(<PairingApprovalDialog />);
    emit(REQUEST);

    expect(await screen.findByText(EXTENSION_ID)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith('extension.respondPairing', {
        requestId: 'request-1',
        approve: true,
      }),
    );
  });

  it('denies the pairing request with its id', async () => {
    render(<PairingApprovalDialog />);
    emit(REQUEST);

    await userEvent.click(screen.getByRole('button', { name: 'Deny' }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith('extension.respondPairing', {
        requestId: 'request-1',
        approve: false,
      }),
    );
  });
});
