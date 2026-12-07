import type { PlatformFeeRule, ProductCostProfile } from '@product-intelligence/contracts';

/**
 * Fee rule provenance. Rules kept in this package are estimates unless they are
 * explicitly marked as verified; callers can replace them with configured rows
 * from the database (`fee_profiles`).
 */
export type FeeRuleConfidence = 'default-estimate' | 'verified';

export interface VersionedFeeRule extends PlatformFeeRule {
  effectiveFrom: string;
  sourceUrl: string;
  verifiedAt: string;
  confidence: FeeRuleConfidence;
  notes: string;
}

export interface EtsyFeeRule extends VersionedFeeRule {
  platform: 'etsy';
}

/** Temu seller cooperation models have separate cost structures. */
export type TemuFeeProfile = 'fully-managed' | 'semi-managed' | 'local-seller';

export interface TemuFeeRule extends VersionedFeeRule {
  platform: 'temu';
  profile: TemuFeeProfile;
  settlementModel: 'platform-settled' | 'seller-settled';
  fulfillmentModel: 'platform-fulfilled' | 'seller-fulfilled';
  /** True while the rule holds placeholder rates that must be configured. */
  requiresConfiguration: boolean;
}

/** Cost-profile fields that can override a fee rule on a per-unit basis. */
export type FeeOverrideCosts = Pick<ProductCostProfile, 'platformFees' | 'paymentFees'>;

/**
 * Normalized fee model used by both the calculator and the break-even helper.
 * Keeping the precedence decision here guarantees there is exactly one place
 * where explicit per-unit fees override rule rates.
 */
export interface EffectiveFeeModel {
  transactionFeeRate: number;
  paymentFeeRate: number;
  referralFeeRate: number;
  percentageFeeRate: number;
  fixedPaymentFee: number;
  listingFee: number;
  platformFeeOverridePerUnit: number | undefined;
  paymentFeeOverridePerUnit: number | undefined;
  usesRulePlatformFees: boolean;
  usesRulePaymentFees: boolean;
}

function finiteRate(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
}

function finiteMoney(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Resolves fee precedence for one calculation:
 * 1. A non-zero `costs.platformFees` / `costs.paymentFees` is a per-unit fixed
 *    amount that replaces that rule component (percentage, fixed and listing).
 * 2. Otherwise the rule rates, fixed payment fee and listing fee apply.
 *
 * The two components override independently, so an explicit payment fee does
 * not silently disable the platform transaction/referral/listing fees.
 */
export function resolveEffectiveFeeModel(
  costs: FeeOverrideCosts,
  feeRule: PlatformFeeRule,
): EffectiveFeeModel {
  const platformOverride = finiteMoney(costs.platformFees);
  const paymentOverride = finiteMoney(costs.paymentFees);
  const usesRulePlatformFees = platformOverride === 0;
  const usesRulePaymentFees = paymentOverride === 0;

  const transactionFeeRate = usesRulePlatformFees ? finiteRate(feeRule.transactionFeeRate) : 0;
  const referralFeeRate = usesRulePlatformFees ? finiteRate(feeRule.referralFeeRate) : 0;
  const paymentFeeRate = usesRulePaymentFees ? finiteRate(feeRule.paymentFeeRate) : 0;
  const fixedPaymentFee = usesRulePaymentFees ? finiteMoney(feeRule.fixedPaymentFee) : 0;
  const listingFee = usesRulePlatformFees ? finiteMoney(feeRule.listingFee) : 0;

  return {
    transactionFeeRate,
    paymentFeeRate,
    referralFeeRate,
    percentageFeeRate: transactionFeeRate + referralFeeRate + paymentFeeRate,
    fixedPaymentFee,
    listingFee,
    platformFeeOverridePerUnit: usesRulePlatformFees ? undefined : platformOverride,
    paymentFeeOverridePerUnit: usesRulePaymentFees ? undefined : paymentOverride,
    usesRulePlatformFees,
    usesRulePaymentFees,
  };
}
