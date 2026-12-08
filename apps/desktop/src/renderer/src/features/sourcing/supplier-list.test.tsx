import type { Supplier } from '@product-intelligence/contracts';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SupplierList, supplierVerificationLabel } from './supplier-list';

const SUPPLIER: Supplier = {
  id: 'supplier-1',
  name: 'Shenzhen Example Co.',
  platform: 'Alibaba',
  url: 'https://example.com/supplier-1',
  country: 'CN',
  contact: 'sales@example.com',
  minimumOrderQuantity: 100,
  leadTimeDays: 21,
  verificationStatus: 'verified',
  verifiedAt: '2026-11-20T00:00:00.000Z',
  metadata: {},
};

const STALE_SUPPLIER: Supplier = {
  id: 'supplier-2',
  name: 'Old Quote Trading',
  verificationStatus: 'stale',
  metadata: {},
};

describe('SupplierList', () => {
  it('renders supplier details and verification status', () => {
    render(<SupplierList suppliers={[SUPPLIER, STALE_SUPPLIER]} />);

    const list = screen.getByRole('list', { name: 'Suppliers' });
    expect(within(list).getByText('Shenzhen Example Co.')).toBeInTheDocument();
    expect(within(list).getByText('Alibaba')).toBeInTheDocument();
    expect(within(list).getByText('CN')).toBeInTheDocument();
    expect(within(list).getByText('100')).toBeInTheDocument();
    expect(within(list).getByText('21 days')).toBeInTheDocument();
    expect(within(list).getByText('Verified')).toBeInTheDocument();
    expect(within(list).getByText('Stale')).toBeInTheDocument();
    expect(
      within(list).getByRole('link', { name: 'https://example.com/supplier-1' }),
    ).toHaveAttribute('href', 'https://example.com/supplier-1');
  });

  it('marks missing optional fields instead of inventing values', () => {
    render(<SupplierList suppliers={[STALE_SUPPLIER]} />);

    expect(screen.getAllByText('Not stated')).toHaveLength(5);
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('shows loading, empty and error states honestly', () => {
    const { rerender } = render(<SupplierList suppliers={[]} isLoading />);
    expect(screen.getByText('Loading suppliers…')).toBeInTheDocument();

    rerender(<SupplierList suppliers={[]} />);
    expect(screen.getByText('No supplier data')).toBeInTheDocument();

    rerender(<SupplierList suppliers={[]} error="Supplier service is offline." />);
    expect(screen.getByText('Suppliers unavailable')).toBeInTheDocument();
    expect(screen.getByText('Supplier service is offline.')).toBeInTheDocument();
  });

  it('labels every verification status', () => {
    expect(supplierVerificationLabel('verified')).toBe('Verified');
    expect(supplierVerificationLabel('unverified')).toBe('Unverified');
    expect(supplierVerificationLabel('stale')).toBe('Stale');
  });
});
