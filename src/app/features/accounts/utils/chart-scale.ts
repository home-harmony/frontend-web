import type { LineChartPoint } from '../../../shared/utils/chart-geometry';
import { decimalToScaledUnits } from '../../../shared/utils/decimal-format';
import type { AccountSnapshotResponse } from '../models/accounts-dto';

/** Monthly closing balances as a chronological series for `<app-line-chart>`. */
export function snapshotChartPoints(
  snapshots: readonly AccountSnapshotResponse[],
): LineChartPoint[] {
  return [...snapshots]
    .sort((a, b) => a.year_month.localeCompare(b.year_month))
    .map((s) => ({
      id: s.id,
      label: s.year_month,
      amount: s.closing_balance.amount,
      currency: s.closing_balance.currency,
    }));
}

/** Share of the credit limit in use, rounded half up and capped at 100; `null` without a limit. */
export function computeCreditUtilizationPercent(
  currentBalance: string,
  creditLimit: string | null,
): number | null {
  if (!creditLimit) {
    return null;
  }
  const limitUnits = decimalToScaledUnits(creditLimit);
  if (limitUnits <= 0n) {
    return null;
  }
  const balanceUnits = decimalToScaledUnits(currentBalance);
  if (balanceUnits >= 0n) {
    return 0;
  }
  const pct = Number((-balanceUnits * 100n + limitUnits / 2n) / limitUnits);
  return pct > 100 ? 100 : pct;
}
