import type { ProfitCalculationResult } from '@product-intelligence/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProfitCalculatorPage } from './profit';

const { invokeIpcMock } = vi.hoisted(() => ({
  invokeIpcMock: vi.fn(),
}));

vi.mock('../lib/ipc', () => ({
  invokeIpc: (...args: unknown[]) => invokeIpcMock(...args),
  isIpcClientError: (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value,
}));

const RESULT: ProfitCalculationResult = {
  revenue: 24.99,
  totalVariableCost: 9.5,
  grossProfit: 15.49,
  netProfit: 9.25,
  grossMargin: 0.62,
  netMargin: 0.37,
  breakEvenPrice: 13.5,
};

describe('ProfitCalculatorPage', () => {
  beforeEach(() => {
    invokeIpcMock.mockReset();
  });

  it('describes the page and renders the calculator form', () => {
    render(<ProfitCalculatorPage />);

    expect(
      screen.getByRole('heading', { name: 'Profit Calculator' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Model landed cost, fees, shipping and target margin before committing to a product.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Selling price')).toBeInTheDocument();
    expect(screen.getByLabelText('Purchase cost')).toBeInTheDocument();
  });

  it('wires the page to profit.calculate through IPC', async () => {
    const user = userEvent.setup();
    invokeIpcMock.mockResolvedValueOnce(RESULT);
    render(<ProfitCalculatorPage />);

    await user.type(screen.getByLabelText('Selling price'), '24.99');
    await user.type(screen.getByLabelText('Purchase cost'), '8');
    await user.type(screen.getByLabelText('Platform'), 'Etsy');
    await user.type(screen.getByLabelText('Market'), 'US');
    await user.click(screen.getByRole('button', { name: 'Calculate profit' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith(
        'profit.calculate',
        expect.objectContaining({ sellingPrice: 24.99, quantity: 1 }),
      ),
    );
    expect(await screen.findByText('USD 9.25')).toBeInTheDocument();
  });
});
