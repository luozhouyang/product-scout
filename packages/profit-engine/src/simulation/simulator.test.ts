import { describe, expect, it } from 'vitest';

import { calculateProfit } from '../calculator/calculator.ts';
import type { TemuFeeRule } from '../fee-rules/fee-rule.ts';
import { resolveFeeRule } from '../fee-rules/resolver.ts';
import { TemuProfileRequiredError, simulateProfit } from './simulator.ts';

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

const at = '2026-06-01T00:00:00.000Z';
const feeRule = resolveFeeRule('etsy', 'US', at);
const base = { sellingPrice: 20, quantity: 1, costs, feeRule };

describe('simulateProfit', () => {
  it('runs every scenario through calculateProfit', () => {
    const simulation = simulateProfit({ base, sellingPrices: [15, 25], purchaseCosts: [4, 6], at });

    expect(simulation.base.result).toEqual(calculateProfit(base));
    expect(simulation.scenarios).toHaveLength(1 + 2 + 2);
    for (const scenario of simulation.scenarios) {
      expect(scenario.result).toEqual(
        calculateProfit(scenario.input, { allowPlaceholderFeeRules: true }),
      );
    }
  });

  it('shows higher selling prices and lower purchase costs increase profit', () => {
    const simulation = simulateProfit({ base, sellingPrices: [15, 25], purchaseCosts: [4, 6], at });

    const priceRows = simulation.sensitivity.filter((row) => row.dimension === 'sellingPrice');
    expect(priceRows.map((row) => row.value)).toEqual([15, 25]);
    expect(priceRows[0]!.netProfit).toBeLessThan(priceRows[1]!.netProfit);

    const costRows = simulation.sensitivity.filter((row) => row.dimension === 'purchaseCost');
    expect(costRows[0]!.netProfit).toBeGreaterThan(costRows[1]!.netProfit);
  });

  it('simulates advertising, refunds, exchange rates, markets and platforms', () => {
    const simulation = simulateProfit({
      base,
      advertisingCosts: [1],
      refundRates: [0.05],
      exchangeRates: [0.9],
      markets: ['US', 'GB'],
      platforms: ['etsy', 'temu'],
      at,
      temuProfile: 'fully-managed',
    });

    const advertising = simulation.scenarios.find((s) => s.label === 'advertisingCost=1');
    expect(advertising?.input.costs.advertisingCost).toBe(1);

    const refund = simulation.scenarios.find((s) => s.label === 'refundRate=0.05');
    expect(refund?.input.costs.refundAllowance).toBe(1);

    const fx = simulation.scenarios.find((s) => s.label === 'exchangeRate=0.9');
    expect(fx?.input.sellingPrice).toBe(18);
    expect(fx?.input.costs.purchaseCost).toBe(5);

    const gb = simulation.scenarios.find((s) => s.label === 'market=GB');
    expect(gb?.input.feeRule.market).toBe('GB');

    const temu = simulation.scenarios.find((s) => s.label === 'platform=temu');
    expect(temu?.input.feeRule.platform).toBe('temu');
    expect(temu?.input.feeRule.sourceUrl).not.toContain('etsy.com');
  });

  it('converts revenue only for FX scenarios, leaving costs and fixed fees unchanged', () => {
    const simulation = simulateProfit({ base, exchangeRates: [0.9, 1.2], at });
    const low = simulation.scenarios.find((s) => s.label === 'exchangeRate=0.9');
    const high = simulation.scenarios.find((s) => s.label === 'exchangeRate=1.2');

    expect(low?.input.sellingPrice).toBe(18);
    expect(high?.input.sellingPrice).toBe(24);
    for (const scenario of [low, high]) {
      expect(scenario?.input.costs.purchaseCost).toBe(5);
      expect(scenario?.input.feeRule.listingFee).toBe(0.2);
    }
    expect(low!.result.netProfit).toBeLessThan(high!.result.netProfit);
  });

  it('records effective clamped values in labels and sensitivity rows', () => {
    const simulation = simulateProfit({ base, refundRates: [-0.2], exchangeRates: [-1], at });

    expect(simulation.scenarios.find((s) => s.label === 'refundRate=0')).toBeDefined();
    expect(simulation.scenarios.find((s) => s.label === 'exchangeRate=1')).toBeDefined();
    expect(simulation.sensitivity.find((row) => row.dimension === 'refundRate')?.value).toBe(0);
    expect(simulation.sensitivity.find((row) => row.dimension === 'exchangeRate')?.value).toBe(1);
  });

  it('keeps the base Temu cooperation profile for market scenarios', () => {
    const localSeller = resolveFeeRule('temu', 'US', at, { profile: 'local-seller' });
    const simulation = simulateProfit({
      base: { ...base, feeRule: localSeller },
      markets: ['US', 'GB'],
      at,
    });

    for (const market of ['US', 'GB']) {
      const scenario = simulation.scenarios.find((s) => s.label === `market=${market}`);
      expect((scenario?.input.feeRule as TemuFeeRule).profile).toBe('local-seller');
    }
    expect(simulation.requiresConfiguration).toBe(true);
  });

  it('requires an explicit Temu profile when switching to Temu from another platform', () => {
    expect(() => simulateProfit({ base, platforms: ['temu'], at })).toThrow(
      TemuProfileRequiredError,
    );
  });

  it('surfaces placeholder configuration in scenarios and sensitivity', () => {
    const simulation = simulateProfit({
      base,
      platforms: ['temu'],
      at,
      temuProfile: 'fully-managed',
    });

    const temu = simulation.scenarios.find((s) => s.label === 'platform=temu');
    expect(temu?.result.requiresConfiguration).toBe(true);
    expect(temu?.result.warnings[0]?.code).toBe('fee-rule-requires-configuration');
    expect(simulation.requiresConfiguration).toBe(true);
    expect(
      simulation.sensitivity.find((row) => row.dimension === 'platform')?.requiresConfiguration,
    ).toBe(true);
  });

  it('keeps a sensitivity table aligned with every scenario', () => {
    const simulation = simulateProfit({ base, sellingPrices: [15, 25], at });
    expect(simulation.sensitivity).toHaveLength(simulation.scenarios.length - 1);
    for (const row of simulation.sensitivity) {
      expect(Number.isFinite(row.netProfit)).toBe(true);
      expect(Number.isFinite(row.netMargin)).toBe(true);
      expect(typeof row.requiresConfiguration).toBe('boolean');
    }
  });
});
