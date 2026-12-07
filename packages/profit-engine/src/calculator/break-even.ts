import type { PlatformFeeRule, ProductCostProfile } from '@product-intelligence/contracts';
import { roundCurrency } from '@product-intelligence/shared';

import { resolveEffectiveFeeModel } from '../fee-rules/fee-rule.ts';

/** Coerces a possibly missing/invalid amount to a nonnegative finite number. */
export function perUnitMoney(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Quantity used by deterministic calculations; invalid values fall back to 1. */
export function normalizeQuantity(quantity: number): number {
  return Number.isFinite(quantity) && quantity >= 1 ? Math.trunc(quantity) : 1;
}

/** All per-unit costs except platform/payment fees. */
export function sumPerUnitNonFeeCost(costs: ProductCostProfile): number {
  return (
    perUnitMoney(costs.purchaseCost) +
    perUnitMoney(costs.productionCost) +
    perUnitMoney(costs.packagingCost) +
    perUnitMoney(costs.inboundShipping) +
    perUnitMoney(costs.outboundShipping) +
    perUnitMoney(costs.advertisingCost) +
    perUnitMoney(costs.refundAllowance) +
    perUnitMoney(costs.taxCost) +
    perUnitMoney(costs.otherCosts)
  );
}

/** Product costs used by the gross-profit line (architecture §11.5). */
export function sumPerUnitGrossCost(costs: ProductCostProfile): number {
  return (
    perUnitMoney(costs.purchaseCost) +
    perUnitMoney(costs.productionCost) +
    perUnitMoney(costs.packagingCost) +
    perUnitMoney(costs.inboundShipping)
  );
}

export interface BreakEvenInput {
  costs: ProductCostProfile;
  feeRule: PlatformFeeRule;
  quantity: number;
}

/**
 * Price at which net profit is zero:
 *
 *   (perUnitNonFeeCost + fixedPaymentFee + listingFee / quantity)
 *     / (1 - percentageFeeRate)
 *
 * Explicit per-unit platform/payment fees replace the corresponding rule
 * component. If percentage fees consume the whole price (denominator <= 0),
 * no finite break-even price exists and 0 is returned instead of Infinity/NaN.
 */
export function calculateBreakEvenPrice(input: BreakEvenInput): number {
  const quantity = normalizeQuantity(input.quantity);
  const model = resolveEffectiveFeeModel(input.costs, input.feeRule);
  const perUnitNonFeeCost = sumPerUnitNonFeeCost(input.costs);

  let numerator = perUnitNonFeeCost;
  if (model.usesRulePlatformFees) {
    numerator += model.listingFee / quantity;
  } else {
    numerator += model.platformFeeOverridePerUnit ?? 0;
  }

  if (model.usesRulePaymentFees) {
    numerator += model.fixedPaymentFee;
  } else {
    numerator += model.paymentFeeOverridePerUnit ?? 0;
  }

  const denominator = 1 - model.percentageFeeRate;
  if (denominator <= 0) {
    return 0;
  }

  return Math.max(0, roundCurrency(numerator / denominator));
}
