import { buildLineChartGeometry, type ChartBox } from '../../../shared/utils/chart-geometry';
import { decimalToScaledUnits } from '../../../shared/utils/decimal-format';
import type { AccountSnapshotResponse } from '../models/accounts-dto';
import { computeCreditUtilizationPercent, snapshotChartPoints } from './chart-scale';

const BOX: ChartBox = { width: 600, height: 200, padX: 40, padY: 20 };

function buildSnapshotChartGeometry(snapshots: readonly AccountSnapshotResponse[]) {
  return buildLineChartGeometry(snapshotChartPoints(snapshots), BOX);
}

function makeSnapshot(yearMonth: string, amount: string): AccountSnapshotResponse {
  return {
    id: `snap-${yearMonth}`,
    account_id: 'acc-1',
    year_month: yearMonth,
    closing_balance: { amount, currency: 'MDL' },
    as_of: `${yearMonth}-28T23:59:59Z`,
    computed_at: `${yearMonth}-28T23:59:59Z`,
  };
}

describe('chart-scale', () => {
  it('parses high-precision decimal strings to 4-decimal BigInt units', () => {
    expect(decimalToScaledUnits('28450.50')).toBe(284505000n);
    expect(decimalToScaledUnits('-4250.0025')).toBe(-42500025n);
    expect(decimalToScaledUnits('0')).toBe(0n);
  });

  it('computes credit utilization percentage without JS float drift', () => {
    expect(computeCreditUtilizationPercent('-4250.00', '20000.00')).toBe(21);
    expect(computeCreditUtilizationPercent('500.00', '20000.00')).toBe(0);
    expect(computeCreditUtilizationPercent('-25000.00', '20000.00')).toBe(100);
    expect(computeCreditUtilizationPercent('-100.00', null)).toBeNull();
  });

  it('orders snapshots chronologically and plots positive, negative, and zero balances accurately', () => {
    const geometry = buildSnapshotChartGeometry([
      makeSnapshot('2026-11', '-4250.00'),
      makeSnapshot('2026-09', '1000.00'),
      makeSnapshot('2026-10', '0.00'),
    ]);

    expect(geometry.points.map((p) => p.label)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(geometry.points[0].y).toBeLessThan(geometry.zeroY);
    expect(geometry.points[1].y).toBe(geometry.zeroY);
    expect(geometry.points[2].y).toBeGreaterThan(geometry.zeroY);
    expect(geometry.points[2].isNegative).toBe(true);
  });

  it('centers single-point snapshots and handles empty arrays', () => {
    expect(buildSnapshotChartGeometry([]).points).toEqual([]);

    const single = buildSnapshotChartGeometry([makeSnapshot('2026-11', '0.00')]);
    expect(single.points[0].x).toBe(300);
    expect(single.points[0].y).toBe(100);
  });
});
