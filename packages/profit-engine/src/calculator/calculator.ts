import type {
  PlatformFeeRule,
  ProductCostProfile,
  ProfitCalculationInput,
  ProfitCalculationResult,
} from '@product-intelligence/contracts';
import { fromMinorUnits, toMinorUnits } from '@product-intelligence/shared';

import { resolveEffectiveFeeModel } from '../fee-rules/fee-rule.ts';
import {
  calculateBreakEvenPrice,
  normalizeQuantity,
  perUnitMoney,
  sumPerUnitGrossCost,
  sumPerUnitNonFeeCost,
} from './break-even.ts';

/** Converts minor units back to a major amount, normalizing negative zero. */
function toMajor(amountMinor: number): number {
  const amount = fromMinorUnits(amountMinor);
  return amount === 0 ? 0 : amount;
}

/**
 * Deterministic single-item profit calculation (architecture §11.5).
 *
 * Monetary arithmetic is performed in minor units so boundaries round the same
 * way on every run. Percentage fees are calculated from gross revenue; fixed
 * payment and listing fees are charged per order as described in the spec.
 *
 * Precedence:
 * - non-zero `costs.platformFees` replaces the rule's transaction/referral and
 *   listing components with a per-unit fixed amount;
 * - non-zero `costs.paymentFees` replaces the payment rate and fixed payment
 *   fee with a per-unit fixed amount;
 * - otherwise the resolved fee rule applies.
 */
export function calculateProfit(input: ProfitCalculationInput): ProfitCalculationResult {
  const quantity = normalizeQuantity(input.quantity);
  const sellingPrice = perUnitMoney(input.sellingPrice);
  const costs: ProductCostProfile = input.costs;
  const feeRule: PlatformFeeRule = input.feeRule;
  const model = resolveEffectiveFeeModel(costs, feeRule);

  const revenueMinor = toMinorUnits(sellingPrice * quantity);

  const nonFeeCostMinor = toMinorUnits(sumPerUnitNonFeeCost(costs)) * quantity;

  const platformFeeMinor = model.usesRulePlatformFees
    ? toMinorUnits(sellingPrice * quantity * (model.transactionFeeRate + model.referralFeeRate)) +
      toMinorUnits(model.listingFee)
    : toMinorUnits(model.platformFeeOverridePerUnit ?? 0) * quantity;

  const paymentFeeMinor = model.usesRulePaymentFees
    ? toMinorUnits(sellingPrice * quantity * model.paymentFeeRate) +
      toMinorUnits(model.fixedPaymentFee) * quantity
    : toMinorUnits(model.paymentFeeOverridePerUnit ?? 0) * quantity;

  const totalVariableCostMinor = nonFeeCostMinor + platformFeeMinor + paymentFeeMinor;
  const netProfitMinor = revenueMinor - totalVariableCostMinor;

  const grossCostMinor = toMinorUnits(sumPerUnitGrossCost(costs)) * quantity;
  const grossProfitMinor = revenueMinor - grossCostMinor;

  const revenue = toMajor(revenueMinor);
  const netProfit = toMajor(netProfitMinor);
  const grossProfit = toMajor(grossProfitMinor);

  return {
    revenue,
    totalVariableCost: toMajor(totalVariableCostMinor),
    grossProfit,
    netProfit,
    grossMargin: revenue > 0 ? grossProfit / revenue : 0,
    netMargin: revenue > 0 ? netProfit / revenue : 0,
    breakEvenPrice: calculateBreakEvenPrice({ costs, feeRule, quantity }),
  };
}
