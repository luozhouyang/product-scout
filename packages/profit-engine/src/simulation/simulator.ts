import type {
  PlatformFeeRule,
  ProductCostProfile,
  ProfitCalculationInput,
  ProfitCalculationResult,
} from '@product-intelligence/contracts';
import { roundCurrency } from '@product-intelligence/shared';

import { calculateProfit } from '../calculator/calculator.ts';
import { perUnitMoney } from '../calculator/break-even.ts';
import type { TemuFeeProfile } from '../fee-rules/fee-rule.ts';
import { resolveFeeRule, type ResolveFeeRuleOptions } from '../fee-rules/resolver.ts';

export type SimulationDimension =
  | 'sellingPrice'
  | 'purchaseCost'
  | 'advertisingCost'
  | 'refundRate'
  | 'exchangeRate'
  | 'market'
  | 'platform';

export interface SimulationInput {
  base: ProfitCalculationInput;
  sellingPrices?: readonly number[];
  purchaseCosts?: readonly number[];
  advertisingCosts?: readonly number[];
  /** Refund rate as a share of the selling price, clamped to 0..1. */
  refundRates?: readonly number[];
  /** Multiplier applied to selling price and cost-profile amounts; fee-rule fixed fees stay in the rule currency. */
  exchangeRates?: readonly number[];
  markets?: readonly string[];
  platforms?: readonly string[];
  /** Resolution date for market/platform rules; defaults to the base rule's start. */
  at?: string;
  /** Temu cooperation model used when a platform scenario resolves to Temu. */
  temuProfile?: TemuFeeProfile;
  /** Replace the built-in catalog with configured, verified fee rules. */
  feeRules?: readonly PlatformFeeRule[];
}

export interface SimulationScenario {
  label: string;
  input: ProfitCalculationInput;
  result: ProfitCalculationResult;
}

export interface SensitivityRow {
  dimension: SimulationDimension;
  value: number | string;
  netProfit: number;
  netMargin: number;
}

export interface ProfitSimulationResult {
  base: SimulationScenario;
  scenarios: SimulationScenario[];
  sensitivity: SensitivityRow[];
}

const MONEY_FIELDS: readonly (keyof Pick<
  ProductCostProfile,
  | 'purchaseCost'
  | 'productionCost'
  | 'packagingCost'
  | 'inboundShipping'
  | 'outboundShipping'
  | 'platformFees'
  | 'paymentFees'
  | 'advertisingCost'
  | 'refundAllowance'
  | 'taxCost'
  | 'otherCosts'
>)[] = [
  'purchaseCost',
  'productionCost',
  'packagingCost',
  'inboundShipping',
  'outboundShipping',
  'platformFees',
  'paymentFees',
  'advertisingCost',
  'refundAllowance',
  'taxCost',
  'otherCosts',
];

function createScenario(label: string, input: ProfitCalculationInput): SimulationScenario {
  return { label, input, result: calculateProfit(input) };
}

function clampRate(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function scaleCosts(costs: ProductCostProfile, factor: number): ProductCostProfile {
  const next = { ...costs };
  for (const field of MONEY_FIELDS) {
    next[field] = roundCurrency(next[field] * factor);
  }
  return next;
}

function applyExchangeRate(input: ProfitCalculationInput, rate: number): ProfitCalculationInput {
  const factor = Number.isFinite(rate) && rate > 0 ? rate : 1;
  return {
    ...input,
    sellingPrice: roundCurrency(input.sellingPrice * factor),
    costs: scaleCosts(input.costs, factor),
  };
}

/**
 * Generates one-dimensional what-if scenarios. Every scenario is calculated by
 * `calculateProfit`; the simulator never re-implements the profit formula.
 */
export function simulateProfit(input: SimulationInput): ProfitSimulationResult {
  const baseScenario = createScenario('base', input.base);
  const scenarios: SimulationScenario[] = [baseScenario];
  const sensitivity: SensitivityRow[] = [];

  const at = input.at ?? input.base.feeRule.effectiveFrom;
  const resolverOptions: ResolveFeeRuleOptions = {
    ...(input.temuProfile === undefined ? {} : { profile: input.temuProfile }),
    ...(input.feeRules === undefined ? {} : { rules: input.feeRules }),
  };

  const record = (
    dimension: SimulationDimension,
    value: number | string,
    label: string,
    next: ProfitCalculationInput,
  ): void => {
    const scenario = createScenario(label, next);
    scenarios.push(scenario);
    sensitivity.push({
      dimension,
      value,
      netProfit: scenario.result.netProfit,
      netMargin: scenario.result.netMargin,
    });
  };

  for (const price of input.sellingPrices ?? []) {
    record('sellingPrice', price, `sellingPrice=${price}`, {
      ...input.base,
      sellingPrice: perUnitMoney(price),
    });
  }

  for (const purchaseCost of input.purchaseCosts ?? []) {
    record('purchaseCost', purchaseCost, `purchaseCost=${purchaseCost}`, {
      ...input.base,
      costs: { ...input.base.costs, purchaseCost: perUnitMoney(purchaseCost) },
    });
  }

  for (const advertisingCost of input.advertisingCosts ?? []) {
    record('advertisingCost', advertisingCost, `advertisingCost=${advertisingCost}`, {
      ...input.base,
      costs: { ...input.base.costs, advertisingCost: perUnitMoney(advertisingCost) },
    });
  }

  for (const refundRate of input.refundRates ?? []) {
    const rate = clampRate(refundRate);
    record('refundRate', refundRate, `refundRate=${refundRate}`, {
      ...input.base,
      costs: {
        ...input.base.costs,
        refundAllowance: roundCurrency(input.base.sellingPrice * rate),
      },
    });
  }

  for (const exchangeRate of input.exchangeRates ?? []) {
    record(
      'exchangeRate',
      exchangeRate,
      `exchangeRate=${exchangeRate}`,
      applyExchangeRate(input.base, exchangeRate),
    );
  }

  for (const market of input.markets ?? []) {
    const feeRule = resolveFeeRule(input.base.feeRule.platform, market, at, resolverOptions);
    record('market', market, `market=${market}`, { ...input.base, feeRule });
  }

  for (const platform of input.platforms ?? []) {
    const feeRule = resolveFeeRule(platform, input.base.feeRule.market, at, resolverOptions);
    record('platform', platform, `platform=${platform}`, { ...input.base, feeRule });
  }

  return { base: baseScenario, scenarios, sensitivity };
}
