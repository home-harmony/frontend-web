import { DECIMAL_SCALE, decimalToScaledUnits } from './decimal-format';

/** One value of a line series; `amount` is a backend decimal string (no float money, rules §4). */
export interface LineChartPoint {
  readonly id: string;
  readonly label: string;
  readonly amount: string;
  readonly currency: string;
}

export interface PlottedPoint extends LineChartPoint {
  readonly isNegative: boolean;
  readonly x: number;
  readonly y: number;
}

export interface LineChartGeometry {
  readonly points: readonly PlottedPoint[];
  readonly zeroY: number;
  readonly polylinePoints: string;
}

export interface ChartBox {
  readonly width: number;
  readonly height: number;
  readonly padX: number;
  readonly padY: number;
}

/**
 * Plots `points` left to right in the given order. The y range always includes zero; amounts are
 * scaled with BigInt so only pixel positions are floats.
 */
export function buildLineChartGeometry(
  points: readonly LineChartPoint[],
  box: ChartBox,
): LineChartGeometry {
  if (points.length === 0) {
    return { points: [], zeroY: box.height / 2, polylinePoints: '' };
  }

  const units = points.map((p) => decimalToScaledUnits(p.amount));
  const { minVal, span } = scaledBounds(units);
  const plotW = box.width - box.padX * 2;
  const plotH = box.height - box.padY * 2;
  const toY = (value: bigint): number => {
    const ratioBps = Number(((value - minVal) * 10000n) / span);
    return Math.round((box.padY + plotH - (ratioBps * plotH) / 10000) * 10) / 10;
  };

  const plotted = points.map((point, idx): PlottedPoint => {
    const value = units[idx] ?? 0n;
    const x =
      points.length === 1
        ? box.width / 2
        : Math.round((box.padX + (idx * plotW) / (points.length - 1)) * 10) / 10;
    return { ...point, isNegative: value < 0n, x, y: toY(value) };
  });

  return {
    points: plotted,
    zeroY: toY(0n),
    polylinePoints: plotted.map((p) => `${p.x},${p.y}`).join(' '),
  };
}

function scaledBounds(values: readonly bigint[]): { minVal: bigint; span: bigint } {
  let minVal = 0n;
  let maxVal = 0n;
  for (const val of values) {
    minVal = val < minVal ? val : minVal;
    maxVal = val > maxVal ? val : maxVal;
  }
  const span = maxVal - minVal;
  return span === 0n ? { minVal: -DECIMAL_SCALE, span: DECIMAL_SCALE * 2n } : { minVal, span };
}
