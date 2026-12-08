import type { ProfitSimulationResult } from '@product-intelligence/contracts';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@product-intelligence/ui/components/table';

import { EmptyState } from '../../components/empty-state';

export function formatMoney(value: number, currency: string): string {
  return `${currency} ${value.toFixed(2)}`;
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export interface ProfitSimulationTableProps {
  /** Rows returned by `profit.simulate`; `undefined` until a run completes. */
  rows?: readonly ProfitSimulationResult[] | undefined;
  isLoading?: boolean | undefined;
  /** Human-readable, already-redacted error text. */
  error?: string | null | undefined;
}

/**
 * Scenario table for `profit.simulate`.
 *
 * It renders exactly the rows returned by the main process: no scenario is
 * derived, extrapolated or recomputed in the renderer. A row whose simulation
 * failed is absent from the response and therefore absent here.
 */
export function ProfitSimulationTable({ rows, isLoading, error }: ProfitSimulationTableProps) {
  if (isLoading === true) {
    return <EmptyState title="Running simulation…" />;
  }

  if (error !== undefined && error !== null) {
    return <EmptyState title="Simulation unavailable" description={error} />;
  }

  if (rows === undefined) {
    return (
      <EmptyState
        title="No simulation yet"
        description="Run a simulation to compare selling price, purchase cost, advertising, refund rate and exchange rate scenarios."
      />
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title="No simulation rows returned"
        description="The simulation returned no scenarios for the requested values."
      />
    );
  }

  return (
    <Table aria-label="Profit simulation results">
      <TableHeader>
        <TableRow>
          <TableHead>Scenario</TableHead>
          <TableHead>Selling price</TableHead>
          <TableHead>Purchase cost</TableHead>
          <TableHead>Advertising</TableHead>
          <TableHead>Refund allowance</TableHead>
          <TableHead>Net profit</TableHead>
          <TableHead>Net margin</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => {
          const currency = row.input.costs.currency;
          return (
            <TableRow key={`${row.label}-${index}`}>
              <TableCell className="font-mono text-xs">{row.label}</TableCell>
              <TableCell>{formatMoney(row.input.sellingPrice, currency)}</TableCell>
              <TableCell>{formatMoney(row.input.costs.purchaseCost, currency)}</TableCell>
              <TableCell>{formatMoney(row.input.costs.advertisingCost, currency)}</TableCell>
              <TableCell>{formatMoney(row.input.costs.refundAllowance, currency)}</TableCell>
              <TableCell>{formatMoney(row.result.netProfit, currency)}</TableCell>
              <TableCell>{formatPercent(row.result.netMargin)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
