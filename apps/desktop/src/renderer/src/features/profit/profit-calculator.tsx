import type {
  PlatformFeeRule,
  ProductCostProfile,
  ProfitCalculationInput,
  ProfitCalculationResult,
  ProfitSimulationInput,
  ProfitSimulationResult,
} from '@product-intelligence/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Input } from '@product-intelligence/ui/components/input';
import { Label } from '@product-intelligence/ui/components/label';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { redactFailureReason } from '../../components/task-diagnostics';
import { invokeIpc, isIpcClientError } from '../../lib/ipc';
import { ProfitSimulationTable, formatMoney, formatPercent } from './profit-simulation-table';

type CostFieldKey =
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
  | 'otherCosts';

interface FormState extends Record<CostFieldKey, string> {
  sellingPrice: string;
  quantity: string;
  currency: string;
  platform: string;
  market: string;
  effectiveFrom: string;
  effectiveTo: string;
  transactionFeeRate: string;
  paymentFeeRate: string;
  referralFeeRate: string;
  fixedPaymentFee: string;
  listingFee: string;
  sourceUrl: string;
  verifiedAt: string;
}

const COST_FIELDS: readonly { key: CostFieldKey; label: string }[] = [
  { key: 'purchaseCost', label: 'Purchase cost' },
  { key: 'productionCost', label: 'Production cost' },
  { key: 'packagingCost', label: 'Packaging cost' },
  { key: 'inboundShipping', label: 'Inbound shipping' },
  { key: 'outboundShipping', label: 'Outbound shipping' },
  { key: 'platformFees', label: 'Platform fees' },
  { key: 'paymentFees', label: 'Payment fees' },
  { key: 'advertisingCost', label: 'Advertising cost' },
  { key: 'refundAllowance', label: 'Refund allowance' },
  { key: 'taxCost', label: 'Tax cost' },
  { key: 'otherCosts', label: 'Other costs' },
];

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyForm(): FormState {
  return {
    sellingPrice: '',
    quantity: '1',
    currency: 'USD',
    platform: '',
    market: '',
    effectiveFrom: todayDateInput(),
    effectiveTo: '',
    transactionFeeRate: '',
    paymentFeeRate: '',
    referralFeeRate: '',
    fixedPaymentFee: '',
    listingFee: '',
    sourceUrl: '',
    verifiedAt: '',
    purchaseCost: '',
    productionCost: '',
    packagingCost: '',
    inboundShipping: '',
    outboundShipping: '',
    platformFees: '',
    paymentFees: '',
    advertisingCost: '',
    refundAllowance: '',
    taxCost: '',
    otherCosts: '',
  };
}

interface ActionError {
  code?: string | undefined;
  message: string;
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };
type BuildResult = { ok: true; input: ProfitCalculationInput } | { ok: false; error: string };

function describeActionError(error: unknown, fallback: string): ActionError {
  const rawMessage =
    isIpcClientError(error) || error instanceof Error
      ? error.message
      : typeof error === 'object' &&
          error !== null &&
          'message' in error &&
          typeof (error as { message?: unknown }).message === 'string'
        ? ((error as { message: string }).message ?? '')
        : '';
  const message = redactFailureReason(rawMessage === '' ? undefined : rawMessage) ?? fallback;

  if (isIpcClientError(error)) {
    return { code: error.code, message };
  }
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return {
    ...(typeof code === 'string' && code.length > 0 ? { code } : {}),
    message,
  };
}

function requiredNonNegative(value: string, label: string): ParseResult<number> {
  const trimmed = value.trim();
  if (trimmed === '') {
    return { ok: false, error: `${label} is required.` };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, error: `${label} must be a non-negative number.` };
  }
  return { ok: true, value: parsed };
}

function optionalNonNegative(
  value: string,
  label: string,
  emptyValue: number,
): ParseResult<number> {
  const trimmed = value.trim();
  if (trimmed === '') {
    return { ok: true, value: emptyValue };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, error: `${label} must be a non-negative number.` };
  }
  return { ok: true, value: parsed };
}

function optionalAmount(value: string, label: string): ParseResult<number | undefined> {
  const trimmed = value.trim();
  if (trimmed === '') {
    return { ok: true, value: undefined };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, error: `${label} must be a non-negative number.` };
  }
  return { ok: true, value: parsed };
}

/** Fee-rule rates are entered as percentages and sent as 0–1 fractions. */
function optionalPercent(value: string, label: string): ParseResult<number | undefined> {
  const trimmed = value.trim();
  if (trimmed === '') {
    return { ok: true, value: undefined };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return { ok: false, error: `${label} must be between 0 and 100.` };
  }
  return { ok: true, value: parsed / 100 };
}

function dateInputToIso(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }
  const date = new Date(`${trimmed}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function buildInput(form: FormState): BuildResult {
  const sellingPrice = requiredNonNegative(form.sellingPrice, 'Selling price');
  if (!sellingPrice.ok) {
    return sellingPrice;
  }

  const quantity = Number(form.quantity.trim());
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, error: 'Quantity must be a positive whole number.' };
  }

  const platform = form.platform.trim();
  if (platform === '') {
    return { ok: false, error: 'Platform is required.' };
  }
  const market = form.market.trim();
  if (market === '') {
    return { ok: false, error: 'Market is required.' };
  }

  const currency = form.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: 'Currency must be a three-letter ISO 4217 code.' };
  }

  const effectiveFrom = dateInputToIso(form.effectiveFrom);
  if (effectiveFrom === undefined) {
    return { ok: false, error: 'Effective from is required.' };
  }
  const effectiveTo = dateInputToIso(form.effectiveTo);
  if (form.effectiveTo.trim() !== '' && effectiveTo === undefined) {
    return { ok: false, error: 'Effective to must be a valid date.' };
  }
  const verifiedAt = dateInputToIso(form.verifiedAt);
  if (form.verifiedAt.trim() !== '' && verifiedAt === undefined) {
    return { ok: false, error: 'Verified at must be a valid date.' };
  }

  const purchaseCost = optionalNonNegative(form.purchaseCost, 'Purchase cost', 0);
  if (!purchaseCost.ok) {
    return purchaseCost;
  }
  const productionCost = optionalNonNegative(form.productionCost, 'Production cost', 0);
  if (!productionCost.ok) {
    return productionCost;
  }
  const packagingCost = optionalNonNegative(form.packagingCost, 'Packaging cost', 0);
  if (!packagingCost.ok) {
    return packagingCost;
  }
  const inboundShipping = optionalNonNegative(form.inboundShipping, 'Inbound shipping', 0);
  if (!inboundShipping.ok) {
    return inboundShipping;
  }
  const outboundShipping = optionalNonNegative(form.outboundShipping, 'Outbound shipping', 0);
  if (!outboundShipping.ok) {
    return outboundShipping;
  }
  const platformFees = optionalNonNegative(form.platformFees, 'Platform fees', 0);
  if (!platformFees.ok) {
    return platformFees;
  }
  const paymentFees = optionalNonNegative(form.paymentFees, 'Payment fees', 0);
  if (!paymentFees.ok) {
    return paymentFees;
  }
  const advertisingCost = optionalNonNegative(form.advertisingCost, 'Advertising cost', 0);
  if (!advertisingCost.ok) {
    return advertisingCost;
  }
  const refundAllowance = optionalNonNegative(form.refundAllowance, 'Refund allowance', 0);
  if (!refundAllowance.ok) {
    return refundAllowance;
  }
  const taxCost = optionalNonNegative(form.taxCost, 'Tax cost', 0);
  if (!taxCost.ok) {
    return taxCost;
  }
  const otherCosts = optionalNonNegative(form.otherCosts, 'Other costs', 0);
  if (!otherCosts.ok) {
    return otherCosts;
  }

  const transactionFeeRate = optionalPercent(form.transactionFeeRate, 'Transaction fee rate');
  if (!transactionFeeRate.ok) {
    return transactionFeeRate;
  }
  const paymentFeeRate = optionalPercent(form.paymentFeeRate, 'Payment fee rate');
  if (!paymentFeeRate.ok) {
    return paymentFeeRate;
  }
  const referralFeeRate = optionalPercent(form.referralFeeRate, 'Referral fee rate');
  if (!referralFeeRate.ok) {
    return referralFeeRate;
  }
  const fixedPaymentFee = optionalAmount(form.fixedPaymentFee, 'Fixed payment fee');
  if (!fixedPaymentFee.ok) {
    return fixedPaymentFee;
  }
  const listingFee = optionalAmount(form.listingFee, 'Listing fee');
  if (!listingFee.ok) {
    return listingFee;
  }

  const sourceUrl = form.sourceUrl.trim();
  if (sourceUrl !== '') {
    try {
      // The contract requires a URL; reject unusable input before the IPC call.
      new URL(sourceUrl);
    } catch {
      return { ok: false, error: 'Source URL must be a valid URL.' };
    }
  }

  const costs: ProductCostProfile = {
    purchaseCost: purchaseCost.value,
    productionCost: productionCost.value,
    packagingCost: packagingCost.value,
    inboundShipping: inboundShipping.value,
    outboundShipping: outboundShipping.value,
    platformFees: platformFees.value,
    paymentFees: paymentFees.value,
    advertisingCost: advertisingCost.value,
    refundAllowance: refundAllowance.value,
    taxCost: taxCost.value,
    otherCosts: otherCosts.value,
    currency,
  };

  const feeRule: PlatformFeeRule = {
    platform,
    market,
    effectiveFrom,
    ...(effectiveTo === undefined ? {} : { effectiveTo }),
    ...(transactionFeeRate.value === undefined
      ? {}
      : { transactionFeeRate: transactionFeeRate.value }),
    ...(paymentFeeRate.value === undefined ? {} : { paymentFeeRate: paymentFeeRate.value }),
    ...(referralFeeRate.value === undefined ? {} : { referralFeeRate: referralFeeRate.value }),
    ...(fixedPaymentFee.value === undefined ? {} : { fixedPaymentFee: fixedPaymentFee.value }),
    ...(listingFee.value === undefined ? {} : { listingFee: listingFee.value }),
    ...(sourceUrl === '' ? {} : { sourceUrl }),
    ...(verifiedAt === undefined ? {} : { verifiedAt }),
  };

  return {
    ok: true,
    input: {
      sellingPrice: sellingPrice.value,
      quantity,
      costs,
      feeRule,
    },
  };
}

function parseNumberList(
  value: string,
  label: string,
  options: { min: number; max?: number; divideBy100?: boolean; positive?: boolean },
): ParseResult<number[]> {
  const parts = value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const values: number[] = [];

  for (const part of parts) {
    const parsed = Number(part);
    const outOfBounds =
      !Number.isFinite(parsed) ||
      parsed < options.min ||
      (options.positive === true && parsed <= options.min) ||
      (options.max !== undefined && parsed > options.max);
    if (outOfBounds) {
      const bounds =
        options.positive === true
          ? `greater than ${options.min}`
          : options.max === undefined
            ? `at least ${options.min}`
            : `between ${options.min} and ${options.max}`;
      return {
        ok: false,
        error: `${label} must be a comma-separated list of numbers ${bounds}.`,
      };
    }
    values.push(options.divideBy100 === true ? parsed / 100 : parsed);
  }

  return { ok: true, value: values };
}

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'number' | 'date' | 'url' | undefined;
  placeholder?: string | undefined;
  step?: string | undefined;
  min?: string | undefined;
  hint?: string | undefined;
}

function Field({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  step,
  min,
  hint,
}: FieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        {...(step === undefined ? {} : { step })}
        {...(min === undefined ? {} : { min })}
        {...(type === 'number' ? { inputMode: 'decimal' as const } : {})}
      />
      {hint === undefined ? null : <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

interface ResultMetric {
  label: string;
  value: string;
}

interface SimulationFormState {
  sellingPrices: string;
  purchaseCosts: string;
  advertisingCosts: string;
  refundRates: string;
  exchangeRates: string;
}

function createEmptySimulationForm(): SimulationFormState {
  return {
    sellingPrices: '',
    purchaseCosts: '',
    advertisingCosts: '',
    refundRates: '',
    exchangeRates: '',
  };
}

function resultMetrics(
  result: ProfitCalculationResult | undefined,
  currency: string,
): ResultMetric[] {
  if (result === undefined) {
    return [
      { label: 'Revenue', value: '—' },
      { label: 'Total variable cost', value: '—' },
      { label: 'Gross profit', value: '—' },
      { label: 'Net profit', value: '—' },
      { label: 'Gross margin', value: '—' },
      { label: 'Net margin', value: '—' },
      { label: 'Break-even price', value: '—' },
    ];
  }

  return [
    { label: 'Revenue', value: formatMoney(result.revenue, currency) },
    { label: 'Total variable cost', value: formatMoney(result.totalVariableCost, currency) },
    { label: 'Gross profit', value: formatMoney(result.grossProfit, currency) },
    { label: 'Net profit', value: formatMoney(result.netProfit, currency) },
    { label: 'Gross margin', value: formatPercent(result.grossMargin) },
    { label: 'Net margin', value: formatPercent(result.netMargin) },
    { label: 'Break-even price', value: formatMoney(result.breakEvenPrice, currency) },
  ];
}

/**
 * Profit calculator (§15.1).
 *
 * Every monetary and margin figure is produced by `profit.calculate` and
 * `profit.simulate`; this component never re-implements the profit formula.
 * The form starts empty apart from the quantity, currency and effective date,
 * so no fee rate or cost is invented before the user enters one.
 */
export function ProfitCalculator() {
  const [form, setForm] = useState<FormState>(createEmptyForm);
  const [result, setResult] = useState<ProfitCalculationResult | undefined>(undefined);
  const [resultCurrency, setResultCurrency] = useState('USD');
  const [calculateError, setCalculateError] = useState<ActionError | undefined>(undefined);
  const [calculating, setCalculating] = useState(false);
  const [simulationRows, setSimulationRows] = useState<
    readonly ProfitSimulationResult[] | undefined
  >(undefined);
  const [simulationForm, setSimulationForm] =
    useState<SimulationFormState>(createEmptySimulationForm);
  const [simulationError, setSimulationError] = useState<string | undefined>(undefined);
  const [simulating, setSimulating] = useState(false);
  const [scenarioName, setScenarioName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<ActionError | undefined>(undefined);
  const [savedScenarioName, setSavedScenarioName] = useState<string | undefined>(undefined);

  const setField = (key: keyof FormState, value: string): void => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleCalculate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const built = buildInput(form);
    if (!built.ok) {
      setCalculateError({ message: built.error });
      return;
    }
    const { input } = built;
    setCalculateError(undefined);
    setCalculating(true);
    void (async () => {
      try {
        const calculated = await invokeIpc('profit.calculate', input);
        setResult(calculated);
        setResultCurrency(input.costs.currency);
      } catch (error) {
        setCalculateError(describeActionError(error, 'The profit calculation failed.'));
      } finally {
        setCalculating(false);
      }
    })();
  };

  const handleSimulate = (): void => {
    const built = buildInput(form);
    if (!built.ok) {
      setSimulationError(built.error);
      setSimulationRows(undefined);
      return;
    }

    const sellingPrices = parseNumberList(simulationForm.sellingPrices, 'Selling prices', {
      min: 0,
    });
    const purchaseCosts = parseNumberList(simulationForm.purchaseCosts, 'Purchase costs', {
      min: 0,
    });
    const advertisingCosts = parseNumberList(simulationForm.advertisingCosts, 'Advertising costs', {
      min: 0,
    });
    const refundRates = parseNumberList(simulationForm.refundRates, 'Refund rates', {
      min: 0,
      max: 100,
      divideBy100: true,
    });
    const exchangeRates = parseNumberList(simulationForm.exchangeRates, 'Exchange rates', {
      min: 0,
      positive: true,
    });
    if (!sellingPrices.ok) {
      setSimulationError(sellingPrices.error);
      return;
    }
    if (!purchaseCosts.ok) {
      setSimulationError(purchaseCosts.error);
      return;
    }
    if (!advertisingCosts.ok) {
      setSimulationError(advertisingCosts.error);
      return;
    }
    if (!refundRates.ok) {
      setSimulationError(refundRates.error);
      return;
    }
    if (!exchangeRates.ok) {
      setSimulationError(exchangeRates.error);
      return;
    }

    const input: ProfitSimulationInput = {
      base: built.input,
      ...(sellingPrices.value.length === 0 ? {} : { sellingPrices: sellingPrices.value }),
      ...(purchaseCosts.value.length === 0 ? {} : { purchaseCosts: purchaseCosts.value }),
      ...(advertisingCosts.value.length === 0 ? {} : { advertisingCosts: advertisingCosts.value }),
      ...(refundRates.value.length === 0 ? {} : { refundRates: refundRates.value }),
      ...(exchangeRates.value.length === 0 ? {} : { exchangeRates: exchangeRates.value }),
    };

    setSimulationError(undefined);
    setSimulationRows(undefined);
    setSimulating(true);
    void (async () => {
      try {
        const rows = await invokeIpc('profit.simulate', input);
        setSimulationRows(rows);
      } catch (error) {
        setSimulationError(describeActionError(error, 'The simulation failed.').message);
      } finally {
        setSimulating(false);
      }
    })();
  };

  const handleSave = (): void => {
    const name = scenarioName.trim();
    if (name === '') {
      setSaveError({ message: 'Scenario name is required.' });
      return;
    }
    const built = buildInput(form);
    if (!built.ok) {
      setSaveError({ message: built.error });
      return;
    }

    setSaveError(undefined);
    setSavedScenarioName(undefined);
    setSaving(true);
    void (async () => {
      try {
        const scenario = await invokeIpc('profit.saveScenario', { name, input: built.input });
        setSavedScenarioName(scenario.name);
      } catch (error) {
        setSaveError(describeActionError(error, 'Saving the scenario failed.'));
      } finally {
        setSaving(false);
      }
    })();
  };

  const metrics = resultMetrics(result, resultCurrency);

  return (
    <div className="flex flex-col gap-6">
      <form
        aria-label="Profit calculation form"
        className="flex flex-col gap-4"
        onSubmit={handleCalculate}
      >
        <Card>
          <CardHeader>
            <CardTitle>Price and volume</CardTitle>
            <CardDescription>
              Enter your selling price and quantity. Results use the fee rule below and are
              calculated by the main process.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              id="profit-selling-price"
              label="Selling price"
              type="number"
              min="0"
              step="0.01"
              value={form.sellingPrice}
              onChange={(value) => setField('sellingPrice', value)}
            />
            <Field
              id="profit-quantity"
              label="Quantity"
              type="number"
              min="1"
              step="1"
              value={form.quantity}
              onChange={(value) => setField('quantity', value)}
            />
            <Field
              id="profit-currency"
              label="Currency"
              value={form.currency}
              placeholder="USD"
              onChange={(value) => setField('currency', value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Product cost profile</CardTitle>
            <CardDescription>
              Amounts are per unit in the selected currency. Leave a field empty when the cost does
              not apply.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {COST_FIELDS.map((field) => (
              <Field
                key={field.key}
                id={`profit-${field.key}`}
                label={field.label}
                type="number"
                min="0"
                step="0.01"
                value={form[field.key]}
                onChange={(value) => setField(field.key, value)}
              />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Platform fee rule</CardTitle>
            <CardDescription>
              Rates are percentages of the selling price; fixed fees and the listing fee are
              amounts. Leave a rate empty when the rule does not define it.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              id="profit-platform"
              label="Platform"
              value={form.platform}
              placeholder="Etsy or Temu"
              onChange={(value) => setField('platform', value)}
            />
            <Field
              id="profit-market"
              label="Market"
              value={form.market}
              placeholder="US"
              onChange={(value) => setField('market', value)}
            />
            <Field
              id="profit-effective-from"
              label="Effective from"
              type="date"
              value={form.effectiveFrom}
              onChange={(value) => setField('effectiveFrom', value)}
            />
            <Field
              id="profit-effective-to"
              label="Effective to"
              type="date"
              value={form.effectiveTo}
              onChange={(value) => setField('effectiveTo', value)}
            />
            <Field
              id="profit-transaction-fee-rate"
              label="Transaction fee rate (%)"
              type="number"
              min="0"
              step="0.01"
              value={form.transactionFeeRate}
              onChange={(value) => setField('transactionFeeRate', value)}
            />
            <Field
              id="profit-payment-fee-rate"
              label="Payment fee rate (%)"
              type="number"
              min="0"
              step="0.01"
              value={form.paymentFeeRate}
              onChange={(value) => setField('paymentFeeRate', value)}
            />
            <Field
              id="profit-referral-fee-rate"
              label="Referral fee rate (%)"
              type="number"
              min="0"
              step="0.01"
              value={form.referralFeeRate}
              onChange={(value) => setField('referralFeeRate', value)}
            />
            <Field
              id="profit-fixed-payment-fee"
              label="Fixed payment fee"
              type="number"
              min="0"
              step="0.01"
              value={form.fixedPaymentFee}
              onChange={(value) => setField('fixedPaymentFee', value)}
            />
            <Field
              id="profit-listing-fee"
              label="Listing fee"
              type="number"
              min="0"
              step="0.01"
              value={form.listingFee}
              onChange={(value) => setField('listingFee', value)}
            />
            <Field
              id="profit-source-url"
              label="Source URL"
              type="url"
              value={form.sourceUrl}
              placeholder="https://example.com/fee-schedule"
              onChange={(value) => setField('sourceUrl', value)}
            />
            <Field
              id="profit-verified-at"
              label="Verified at"
              type="date"
              value={form.verifiedAt}
              onChange={(value) => setField('verifiedAt', value)}
            />
          </CardContent>
        </Card>

        <div>
          <Button type="submit" disabled={calculating}>
            {calculating ? 'Calculating…' : 'Calculate profit'}
          </Button>
        </div>
      </form>

      {calculateError === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>
            {calculateError.code === 'NOT_IMPLEMENTED'
              ? 'Profit calculator is not available yet'
              : 'Could not calculate profit'}
          </AlertTitle>
          <AlertDescription>{calculateError.message}</AlertDescription>
        </Alert>
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>Fee rule source</CardTitle>
          <CardDescription>
            Read-only provenance for the fee rule sent with each calculation.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Platform</dt>
              <dd className="truncate text-sm">{form.platform.trim() || 'Not specified'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Market</dt>
              <dd className="truncate text-sm">{form.market.trim() || 'Not specified'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Effective</dt>
              <dd className="truncate text-sm">
                {form.effectiveFrom || 'Not specified'}
                {form.effectiveTo === '' ? '' : ` – ${form.effectiveTo}`}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Verified at</dt>
              <dd className="truncate text-sm">{form.verifiedAt || 'Not verified'}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2 xl:col-span-4">
              <dt className="text-xs text-muted-foreground">Source URL</dt>
              <dd className="truncate text-sm">
                {form.sourceUrl.trim() === '' ? (
                  'Not provided'
                ) : (
                  <a
                    className="underline underline-offset-3"
                    href={form.sourceUrl.trim()}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {form.sourceUrl.trim()}
                  </a>
                )}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <section aria-label="Profit results" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Results</h2>
        <p className="text-sm text-muted-foreground">
          {result === undefined
            ? 'Enter the price and cost profile, then calculate to see the figures returned by the main process.'
            : 'Figures from the last successful calculation. They are not recomputed in this view.'}
        </p>
        <div
          role="list"
          aria-label="Profit result cards"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {metrics.map((metric) => (
            <Card key={metric.label} role="listitem" size="sm">
              <CardHeader>
                <CardTitle>{metric.label}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xl font-semibold tabular-nums">{metric.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Simulation</CardTitle>
          <CardDescription>
            Comma-separated values are sent to the simulation channel. Refund rates are percentages;
            exchange rates are revenue multipliers. Empty fields are omitted.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              id="profit-simulation-selling-prices"
              label="Selling prices"
              value={simulationForm.sellingPrices}
              placeholder="e.g. 19.99, 24.99"
              onChange={(value) =>
                setSimulationForm((current) => ({ ...current, sellingPrices: value }))
              }
              hint="Comma-separated alternative selling prices."
            />
            <Field
              id="profit-simulation-purchase-costs"
              label="Purchase costs"
              value={simulationForm.purchaseCosts}
              placeholder="e.g. 6, 8"
              onChange={(value) =>
                setSimulationForm((current) => ({ ...current, purchaseCosts: value }))
              }
              hint="Comma-separated alternative purchase costs."
            />
            <Field
              id="profit-simulation-advertising"
              label="Advertising costs"
              value={simulationForm.advertisingCosts}
              placeholder="e.g. 1, 2"
              onChange={(value) =>
                setSimulationForm((current) => ({ ...current, advertisingCosts: value }))
              }
              hint="Comma-separated per-unit advertising costs."
            />
            <Field
              id="profit-simulation-refund-rates"
              label="Refund rates (%)"
              value={simulationForm.refundRates}
              placeholder="e.g. 2, 5"
              onChange={(value) =>
                setSimulationForm((current) => ({ ...current, refundRates: value }))
              }
              hint="Comma-separated percentages."
            />
            <Field
              id="profit-simulation-exchange-rates"
              label="Exchange rates"
              value={simulationForm.exchangeRates}
              placeholder="e.g. 0.9, 1.1"
              onChange={(value) =>
                setSimulationForm((current) => ({ ...current, exchangeRates: value }))
              }
              hint="Comma-separated positive revenue multipliers."
            />
          </div>
          <div>
            <Button type="button" variant="outline" disabled={simulating} onClick={handleSimulate}>
              {simulating ? 'Running…' : 'Run simulation'}
            </Button>
          </div>
          <ProfitSimulationTable
            rows={simulationRows}
            isLoading={simulating}
            error={simulationError}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Save scenario</CardTitle>
          <CardDescription>
            Persist the current input and its calculated result under a name.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 sm:max-w-sm">
            <Label htmlFor="profit-scenario-name">Scenario name</Label>
            <Input
              id="profit-scenario-name"
              value={scenarioName}
              placeholder="e.g. Q4 Etsy plan"
              onChange={(event) => setScenarioName(event.target.value)}
            />
          </div>
          <div>
            <Button type="button" disabled={saving} onClick={handleSave}>
              {saving ? 'Saving…' : 'Save scenario'}
            </Button>
          </div>

          {saveError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>
                {saveError.code === 'NOT_IMPLEMENTED'
                  ? 'Saving scenarios is not available yet'
                  : 'Could not save scenario'}
              </AlertTitle>
              <AlertDescription>{saveError.message}</AlertDescription>
            </Alert>
          )}

          {savedScenarioName === undefined ? null : (
            <Alert>
              <CircleCheck />
              <AlertTitle>Scenario saved</AlertTitle>
              <AlertDescription>Saved &quot;{savedScenarioName}&quot;.</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
