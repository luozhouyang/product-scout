import { describe, expect, it } from 'vitest';

import type { TemuFeeRule } from '../fee-rules/fee-rule.ts';
import { FeeRuleNotFoundError, resolveFeeRule } from '../fee-rules/resolver.ts';
import { calculateProfit } from './calculator.ts';

const costs = {
  purchaseCost: 5,
  productionCost: 0,
  packagingCost: 0.5,
  inboundShipping: 1,
  outboundShipping: 2,
  platformFees: 0,
  paymentFees: 0,
  advertisingCost: 0,
  refundAllowance: 0,
  taxCost: 0,
  otherCosts: 0,
  currency: 'USD',
};

const feeRule = {
  platform: 'etsy',
  market: 'US',
  effectiveFrom: '2026-01-01T00:00:00.000Z',
  transactionFeeRate: 0.065,
  paymentFeeRate: 0.03,
  fixedPaymentFee: 0.25,
  listingFee: 0.2,
};

describe('calculateProfit', () => {
  it('calculates revenue, fees and net margin deterministically', () => {
    const result = calculateProfit({ sellingPrice: 20, quantity: 1, costs, feeRule });
    expect(result.revenue).toBe(20);
    expect(result.netProfit).toBeCloseTo(20 - 8.5 - 1.9 - 0.45, 2);
    expect(result.netMargin).toBeCloseTo(result.netProfit / result.revenue, 4);
  });

  it('caps loss and returns negative margin', () => {
    const result = calculateProfit({
      sellingPrice: 5,
      quantity: 1,
      costs: { ...costs, purchaseCost: 20 },
      feeRule,
    });
    expect(result.netProfit).toBeLessThan(0);
    expect(result.netMargin).toBeLessThan(0);
  });

  it('handles zero revenue without NaN', () => {
    const result = calculateProfit({ sellingPrice: 0, quantity: 1, costs, feeRule });
    expect(result.netMargin).toBe(0);
    expect(Number.isNaN(result.breakEvenPrice)).toBe(false);
  });

  it('returns the price at which net profit is approximately zero', () => {
    const base = calculateProfit({ sellingPrice: 20, quantity: 1, costs, feeRule });
    expect(base.breakEvenPrice).toBeCloseTo(8.95 / (1 - 0.095), 2);

    const atBreakEven = calculateProfit({
      sellingPrice: base.breakEvenPrice,
      quantity: 1,
      costs,
      feeRule,
    });
    expect(Math.abs(atBreakEven.netProfit)).toBeLessThan(0.02);
  });

  it('uses explicit per-unit fees instead of fee-rule rates', () => {
    const result = calculateProfit({
      sellingPrice: 20,
      quantity: 2,
      costs: { ...costs, platformFees: 1, paymentFees: 0.5 },
      feeRule,
    });
    // 2 * (1 + 0.5) in explicit fees, no percentage/fixed/listing fees.
    expect(result.netProfit).toBeCloseTo((20 - 8.5 - 1.5) * 2, 2);
    expect(result.breakEvenPrice).toBeCloseTo(8.5 + 1.5, 2);
  });

  it('only overrides the fee component that has an explicit value', () => {
    const result = calculateProfit({
      sellingPrice: 20,
      quantity: 1,
      costs: { ...costs, paymentFees: 0.5 },
      feeRule,
    });
    // platform: 20 * 6.5% + 0.20 listing; payment: explicit 0.50.
    expect(result.netProfit).toBeCloseTo(20 - 8.5 - 1.3 - 0.2 - 0.5, 2);
  });
});

describe('resolveFeeRule', () => {
  it('selects the latest rule effective at the given date', () => {
    const rule = resolveFeeRule('etsy', 'US', '2026-06-01T00:00:00.000Z');
    expect(rule.effectiveFrom).toBe('2026-01-01T00:00:00.000Z');
  });

  it('selects the previous version before the current rule starts', () => {
    const rule = resolveFeeRule('etsy', 'US', '2025-06-01T00:00:00.000Z');
    expect(rule.effectiveFrom).toBe('2024-01-01T00:00:00.000Z');
  });

  it('never returns an Etsy rule for Temu', () => {
    const rule = resolveFeeRule('temu', 'US', '2026-06-01T00:00:00.000Z');
    expect(rule.platform).toBe('temu');
    expect(rule.sourceUrl).not.toContain('etsy.com');
  });

  it('selects explicit Temu cooperation profiles', () => {
    const fullyManaged = resolveFeeRule('temu', 'US', '2026-06-01T00:00:00.000Z', {
      profile: 'fully-managed',
    }) as TemuFeeRule;
    const localSeller = resolveFeeRule('temu', 'US', '2026-06-01T00:00:00.000Z', {
      profile: 'local-seller',
    }) as TemuFeeRule;

    expect(fullyManaged.profile).toBe('fully-managed');
    expect(fullyManaged.fulfillmentModel).toBe('platform-fulfilled');
    expect(fullyManaged.requiresConfiguration).toBe(true);
    expect(localSeller.profile).toBe('local-seller');
    expect(localSeller.fulfillmentModel).toBe('seller-fulfilled');
  });

  it('rejects unknown platforms and periods without a rule', () => {
    expect(() => resolveFeeRule('amazon', 'US', '2026-06-01T00:00:00.000Z')).toThrow(
      FeeRuleNotFoundError,
    );
    expect(() => resolveFeeRule('etsy', 'US', '2020-01-01T00:00:00.000Z')).toThrow(
      FeeRuleNotFoundError,
    );
  });
});
