import type { AccountSnapshotResponse } from '../models/accounts-dto';

const SCALE = 10000n;
const DECIMAL_INPUT_PATTERN = /^([+-])?(\d+)(?:\.(\d+))?$/;

export interface SnapshotChartPoint {
  readonly id: string;
  readonly yearMonth: string;
  readonly closingAmount: string;
  readonly currency: string;
  readonly isNegative: boolean;
  readonly asOf: string;
  readonly computedAt: string;
  readonly x: number;
  readonly y: number;
}

export interface SnapshotChartGeometry {
  readonly points: readonly SnapshotChartPoint[];
  readonly zeroY: number;
  readonly polylinePoints: string;
}

export function decimalToScaledUnits(raw: string): bigint {
  const match = DECIMAL_INPUT_PATTERN.exec(raw.trim());
  if (!match) {
    return 0n;
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2] ?? '0');
  const fracRaw = (match[3] ?? '').slice(0, 4).padEnd(4, '0');
  const frac = BigInt(fracRaw);
  return sign * (whole * SCALE + frac);
}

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
  const usedUnits = -balanceUnits;
  const pct = Number((usedUnits * 100n + limitUnits / 2n) / limitUnits);
  return pct > 100 ? 100 : pct;
}

export function buildSnapshotChartGeometry(
  snapshots: readonly AccountSnapshotResponse[],
  width: number,
  height: number,
  padX: number,
  padY: number,
): SnapshotChartGeometry {
  if (snapshots.length === 0) {
    return { points: [], zeroY: height / 2, polylinePoints: '' };
  }

  const chronological = [...snapshots].sort((a, b) => a.year_month.localeCompare(b.year_month));
  const scaledValues = chronological.map((s) => decimalToScaledUnits(s.closing_balance.amount));
  const { minVal, span } = computeScaledBounds(scaledValues);
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const zeroY = mapUnitsToY(0n, minVal, span, padY, plotH);

  const points = chronological.map((snap, idx) =>
    buildSnapshotChartPoint({
      snap,
      units: scaledValues[idx] ?? 0n,
      idx,
      total: chronological.length,
      width,
      padX,
      padY,
      plotW,
      plotH,
      minVal,
      span,
    }),
  );

  return {
    points,
    zeroY,
    polylinePoints: points.map((p) => `${p.x},${p.y}`).join(' '),
  };
}

function computeScaledBounds(scaledValues: readonly bigint[]): { minVal: bigint; span: bigint } {
  let minVal = 0n;
  let maxVal = 0n;
  for (const val of scaledValues) {
    if (val < minVal) {
      minVal = val;
    }
    if (val > maxVal) {
      maxVal = val;
    }
  }

  const span = maxVal - minVal;
  return span === 0n ? { minVal: -SCALE, span: SCALE * 2n } : { minVal, span };
}

interface SnapshotPointInput {
  readonly snap: AccountSnapshotResponse;
  readonly units: bigint;
  readonly idx: number;
  readonly total: number;
  readonly width: number;
  readonly padX: number;
  readonly padY: number;
  readonly plotW: number;
  readonly plotH: number;
  readonly minVal: bigint;
  readonly span: bigint;
}

function buildSnapshotChartPoint(input: SnapshotPointInput): SnapshotChartPoint {
  const { snap, units, idx, total, width, padX, padY, plotW, plotH, minVal, span } = input;
  const x =
    total === 1
      ? width / 2
      : Math.round((padX + (idx * plotW) / (total - 1)) * 10) / 10;

  return {
    id: snap.id,
    yearMonth: snap.year_month,
    closingAmount: snap.closing_balance.amount,
    currency: snap.closing_balance.currency,
    isNegative: units < 0n,
    asOf: snap.as_of,
    computedAt: snap.computed_at,
    x,
    y: mapUnitsToY(units, minVal, span, padY, plotH),
  };
}

function mapUnitsToY(
  units: bigint,
  minVal: bigint,
  span: bigint,
  padY: number,
  plotH: number,
): number {
  const ratioBps = Number(((units - minVal) * 10000n) / span);
  const rawY = padY + plotH - (ratioBps * plotH) / 10000;
  return Math.round(rawY * 10) / 10;
}
