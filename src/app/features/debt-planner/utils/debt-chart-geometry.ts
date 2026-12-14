import type { MonthlyProjection, PlanSummary, RepaymentStrategy } from '../models/debt-dto';

/**
 * Geometry of the planner's debt chart (mock M12). Pure, so it is tested without a DOM. `t` is the
 * month index of `projections` (0 = the first planned month); amounts are converted to numbers only
 * to place marks, never to show or sum money.
 */

export interface ChartSeries {
  readonly key: RepaymentStrategy;
  /** Translated name shown at the line's end, e.g. "Avalanche 2028-02" (used only when paid off). */
  readonly endText: string;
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
/** Minimum spacing of year labels on the x axis, in px. */
const X_TICK_SPACING = 64;

/** Plot area and scales shared by the helpers below. */
interface Frame {
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly lastT: number;
  readonly step: number;
  x(t: number): number;
  y(value: number): number;
  monthLabel(t: number): string;
}

export function buildDebtChart(
  series: readonly ChartSeries[],
  baseline: PlanSummary,
  size: ChartSize,
  formatTick: (value: number) => string,
): DebtChartGeometry {
  const baselineT =
    baseline.payoff_month !== null && baseline.months > 0 ? baseline.months - 1 : null;
  const frame = frameFor(series, baselineT, size);
  const { plotLeft, plotRight, lastT } = frame;
  return {
    plotLeft,
    plotRight,
    plotTop: frame.plotTop,
    plotBottom: frame.plotBottom,
    lastT,
    series: placeSeries(series, frame),
    yTicks: [0, 1, 2, 3, 4].map((i) => ({
      y: round(frame.y(frame.step * i)),
      label: formatTick(frame.step * i),
    })),
    xTicks: yearTicks(frame),
    baseline:
      baselineT === null || baseline.payoff_month === null
        ? null
        : {
            x: round(frame.x(baselineT)),
            month: baseline.payoff_month,
            labelX: round(frame.x(baselineT)) - 6,
          },
    x: frame.x,
    y: frame.y,
    nearestT: (px) =>
      Math.min(lastT, Math.max(0, Math.round(((px - plotLeft) / (plotRight - plotLeft)) * lastT))),
    monthLabel: frame.monthLabel,
  };
}

/** Bounds and scales: x spans every series and the baseline payoff, y a nice step × 4. */
function frameFor(
  series: readonly ChartSeries[],
  baselineT: number | null,
  size: ChartSize,
): Frame {
  const plotLeft = MARGIN.left;
  const plotRight = size.width - MARGIN.right;
  const plotTop = MARGIN.top;
  const plotBottom = size.height - MARGIN.bottom;
  const firstMonth =
    series.find((s) => s.projections.length > 0)?.projections[0]?.year_month ?? null;
  const lastT = Math.max(1, baselineT ?? 0, ...series.map((s) => s.projections.length - 1));
  const values = series.flatMap((s) => s.projections.map(balanceOf));
  const step = niceStep(Math.max(1, ...values) / 4);
  return {
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    lastT,
    step,
    x: (t) => plotLeft + (t / lastT) * (plotRight - plotLeft),
    y: (value) => plotBottom - (Math.max(0, value) / (step * 4)) * (plotBottom - plotTop),
    monthLabel: (t) => (firstMonth ? addMonths(firstMonth, t) : String(t)),
  };
}

function placeSeries(series: readonly ChartSeries[], frame: Frame): PlacedSeries[] {
  // Paid-off series by the month they end: the first to finish is labelled first.
  const ended = series
    .filter((s) => s.payoffMonth !== null && s.projections.length > 0)
    .sort((a, b) => a.projections.length - b.projections.length)
    .map((s) => s.key);
  return series.map((s) => {
    const last = s.projections.length - 1;
    return {
      key: s.key,
      path: s.projections
        .map((p, t) => `${t === 0 ? 'M' : 'L'}${round(frame.x(t))} ${round(frame.y(balanceOf(p)))}`)
        .join(' '),
      valueAt: (t) => s.projections[t]?.total_remaining_balance.amount ?? (t > last ? '0.00' : ''),
      endLabel: endLabelFor(s, ended.indexOf(s.key), frame),
    };
  });
}

/** The first to finish is named left of its end, the second to the right (if it fits). */
function endLabelFor(s: ChartSeries, order: number, frame: Frame): PlacedSeries['endLabel'] {
  if (order < 0) {
    return null;
  }
  const dotX = round(frame.x(s.projections.length - 1));
  const right = order > 0 && dotX + 8 + END_LABEL_WIDTH <= frame.plotRight;
  return {
    text: s.endText,
    x: right ? dotX + 8 : dotX - 8,
    y: frame.plotBottom - (order === 0 ? 10 : 26),
    anchor: right ? 'start' : 'end',
    dotX,
  };
}

/** One label per January, thinned so they keep `X_TICK_SPACING` apart. */
function yearTicks(frame: Frame): { x: number; label: string }[] {
  const januaries: { t: number; year: string }[] = [];
  for (let t = 0; t <= frame.lastT; t++) {
    const month = frame.monthLabel(t);
    if (month.endsWith('-01')) {
      januaries.push({ t, year: month.slice(0, 4) });
    }
  }
  const maxTicks = Math.max(2, Math.floor((frame.plotRight - frame.plotLeft) / X_TICK_SPACING));
  const every = Math.max(1, Math.ceil(januaries.length / maxTicks));
  return januaries
    .filter((_, i) => i % every === 0)
    .map((j) => ({ x: round(frame.x(j.t)), label: j.year }));
}

/** Only to place a mark; shown values stay the server's strings. */
function balanceOf(projection: MonthlyProjection): number {
  return Number(projection.total_remaining_balance.amount);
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
