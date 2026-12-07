import { describe, expect, it } from 'vitest';

import { calculateProfit } from '../calculator/calculator.ts';
import { resolveFeeRule } from '../fee-rules/resolver.ts';
import { simulateProfit } from './simulator.ts';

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
      expect(scenario.result).toEqual(calculateProfit(scenario.input));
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
    });

    const advertising = simulation.scenarios.find((s) => s.label === 'advertisingCost=1');
    expect(advertising?.input.costs.advertisingCost).toBe(1);

    const refund = simulation.scenarios.find((s) => s.label === 'refundRate=0.05');
    expect(refund?.input.costs.refundAllowance).toBe(1);

    const fx = simulation.scenarios.find((s) => s.label === 'exchangeRate=0.9');
    expect(fx?.input.sellingPrice).toBe(18);
    expect(fx?.input.costs.purchaseCost).toBe(4.5);

    const gb = simulation.scenarios.find((s) => s.label === 'market=GB');
    expect(gb?.input.feeRule.market).toBe('GB');

    const temu = simulation.scenarios.find((s) => s.label === 'platform=temu');
    expect(temu?.input.feeRule.platform).toBe('temu');
    expect(temu?.input.feeRule.sourceUrl).not.toContain('etsy.com');
  });

  it('keeps a sensitivity table aligned with every scenario', () => {
    const simulation = simulateProfit({ base, sellingPrices: [15, 25], at });
    expect(simulation.sensitivity).toHaveLength(simulation.scenarios.length - 1);
    for (const row of simulation.sensitivity) {
      expect(Number.isFinite(row.netProfit)).toBe(true);
      expect(Number.isFinite(row.netMargin)).toBe(true);
    }
  });
});
