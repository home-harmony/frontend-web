import type { MonthlyProjection, PlanSummary, RepaymentStrategy } from '../models/debt-dto';

/**
 * Geometry of the planner's debt chart (mock M12). Pure, so it is tested without a DOM. `t` is the
 * month index of `projections` (0 = the first planned month); amounts are converted to numbers only
 * to place marks, never to show or sum money.
 */

export interface ChartSeries {
  readonly key: RepaymentStrategy;
  readonly label: string;
  readonly projections: readonly MonthlyProjection[];
  /** `YYYY-MM`, or `null` when not paid off within the horizon. */
  readonly payoffMonth: string | null;
}

export interface ChartSize {
  readonly width: number;
  readonly height: number;
}

export interface PlacedSeries {
  readonly key: RepaymentStrategy;
  readonly path: string;
  /** Value at `t` as the server sent it; `0.00` once the series has ended. */
  valueAt(t: number): string;
  readonly endLabel: {
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly anchor: 'start' | 'end';
    readonly dotX: number;
  } | null;
}

export interface DebtChartGeometry {
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly lastT: number;
  readonly series: readonly PlacedSeries[];
  readonly yTicks: readonly { readonly y: number; readonly label: string }[];
  readonly xTicks: readonly { readonly x: number; readonly label: string }[];
  readonly baseline: { readonly x: number; readonly month: string; readonly labelX: number } | null;
  x(t: number): number;
  y(value: number): number;
  nearestT(px: number): number;
  monthLabel(t: number): string;
}

const MARGIN = { left: 56, right: 16, top: 16, bottom: 28 } as const;
/** Rough width of an end label, to keep it inside the plot. */
const END_LABEL_WIDTH = 130;

export function buildDebtChart(
  series: readonly ChartSeries[],
  baseline: PlanSummary,
  size: ChartSize,
  formatTick: (value: number) => string,
): DebtChartGeometry {
  const plotLeft = MARGIN.left;
  const plotRight = size.width - MARGIN.right;
  const plotTop = MARGIN.top;
  const plotBottom = size.height - MARGIN.bottom;

  const firstMonth =
    series.find((s) => s.projections.length > 0)?.projections[0]?.year_month ?? null;
  const baselineT =
    baseline.payoff_month !== null && baseline.months > 0 ? baseline.months - 1 : null;
  const lastT = Math.max(1, baselineT ?? 0, ...series.map((s) => s.projections.length - 1));

  const values = series.flatMap((s) =>
    s.projections.map((p) => Number(p.total_remaining_balance.amount)),
  );
  const step = niceStep(Math.max(1, ...values) / 4);
  const yMax = step * 4;

  const x = (t: number): number => plotLeft + (t / lastT) * (plotRight - plotLeft);
  const y = (value: number): number =>
    plotBottom - (Math.max(0, value) / yMax) * (plotBottom - plotTop);
  const monthLabel = (t: number): string => (firstMonth ? addMonths(firstMonth, t) : String(t));

  const ended = series
    .filter((s) => s.payoffMonth !== null && s.projections.length > 0)
    .map((s) => ({ key: s.key, t: s.projections.length - 1 }))
    .sort((a, b) => a.t - b.t);

  const placed = series.map((s): PlacedSeries => {
    const path = s.projections
      .map(
        (p, t) =>
          `${t === 0 ? 'M' : 'L'}${round(x(t))} ${round(y(Number(p.total_remaining_balance.amount)))}`,
      )
      .join(' ');
    const last = s.projections.length - 1;
    const order = ended.findIndex((e) => e.key === s.key);
    let endLabel: PlacedSeries['endLabel'] = null;
    if (order >= 0) {
      const dotX = round(x(last));
      // The first to finish is named to the left of its end, the second to the right (if it fits).
      const right = order > 0 && dotX + 8 + END_LABEL_WIDTH <= plotRight;
      endLabel = {
        text: `${s.label} ${s.payoffMonth}`,
        x: right ? dotX + 8 : dotX - 8,
        y: plotBottom - (order === 0 ? 10 : 26),
        anchor: right ? 'start' : 'end',
        dotX,
      };
    }
    return {
      key: s.key,
      path,
      valueAt: (t) => s.projections[t]?.total_remaining_balance.amount ?? (t > last ? '0.00' : ''),
      endLabel,
    };
  });

  const yTicks = [0, 1, 2, 3, 4].map((i) => ({
    y: round(y(step * i)),
    label: formatTick(step * i),
  }));

  const maxXTicks = Math.max(2, Math.floor((plotRight - plotLeft) / 64));
  const januaries: { t: number; year: string }[] = [];
  for (let t = 0; t <= lastT; t++) {
    const month = monthLabel(t);
    if (month.endsWith('-01')) {
      januaries.push({ t, year: month.slice(0, 4) });
    }
  }
  const every = Math.max(1, Math.ceil(januaries.length / maxXTicks));
  const xTicks = januaries
    .filter((_, i) => i % every === 0)
    .map((j) => ({ x: round(x(j.t)), label: j.year }));

  return {
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    lastT,
    series: placed,
    yTicks,
    xTicks,
    baseline:
      baselineT === null || baseline.payoff_month === null
        ? null
        : { x: round(x(baselineT)), month: baseline.payoff_month, labelX: round(x(baselineT)) - 6 },
    x,
    y,
    nearestT: (px) =>
      Math.min(lastT, Math.max(0, Math.round(((px - plotLeft) / (plotRight - plotLeft)) * lastT))),
    monthLabel,
  };
}

/** 1, 2, 2.5 or 5 times a power of ten, at least `raw`. */
export function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const factor = [1, 2, 2.5, 5, 10].find((f) => f * power >= raw) ?? 10;
  return factor * power;
}

/** `YYYY-MM` plus `months`. */
export function addMonths(yearMonth: string, months: number): string {
  const [year, month] = yearMonth.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
