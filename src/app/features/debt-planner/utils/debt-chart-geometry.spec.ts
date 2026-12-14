import type { MonthlyProjection } from '../models/debt-dto';
import { addMonths, buildDebtChart, type ChartSeries, niceStep } from './debt-chart-geometry';

const MDL = (amount: string) => ({ amount, currency: 'MDL' });

function projections(start: string, balances: readonly string[]): MonthlyProjection[] {
  return balances.map((balance, t) => ({
    month_index: t,
    year_month: addMonths(start, t),
    loans: [],
    total_payment: MDL('0.00'),
    total_interest: MDL('0.00'),
    total_remaining_balance: MDL(balance),
  }));
}

const SIZE = { width: 720, height: 280 };
const tick = (value: number) => String(value);

describe('debt-chart-geometry', () => {
  it('rounds the scale up to 1, 2, 2.5 or 5 times a power of ten', () => {
    expect(niceStep(130_000)).toBe(200_000);
    expect(niceStep(240)).toBe(250);
    expect(niceStep(0.7)).toBe(1);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-12', 25)).toBe('2029-01');
  });

  it('spans the baseline payoff, names each line at its end and reads values by month', () => {
    const series: ChartSeries[] = [
      {
        key: 'avalanche',
        endText: 'Avalanche 2027-02',
        projections: projections('2026-12', ['900', '400', '0']),
        payoffMonth: '2027-02',
      },
      {
        key: 'snowball',
        endText: 'Snowball 2027-03',
        projections: projections('2026-12', ['900', '500', '100', '0']),
        payoffMonth: '2027-03',
      },
    ];
    const chart = buildDebtChart(
      series,
      { months: 25, total_interest: MDL('10.00'), payoff_month: '2028-12' },
      SIZE,
      tick,
    );

    expect(chart.lastT).toBe(24);
    expect(chart.baseline?.month).toBe('2028-12');
    expect(chart.baseline?.x).toBe(chart.plotRight);
    expect(chart.yTicks.map((t) => t.label)).toEqual(['0', '250', '500', '750', '1000']);
    expect(chart.xTicks.map((t) => t.label)).toEqual(['2027', '2028']);

    const [avalanche, snowball] = chart.series;
    expect(avalanche.endLabel).toMatchObject({ text: 'Avalanche 2027-02', anchor: 'end' });
    expect(snowball.endLabel).toMatchObject({ text: 'Snowball 2027-03', anchor: 'start' });
    expect(avalanche.valueAt(1)).toBe('400');
    expect(avalanche.valueAt(10)).toBe('0.00');
    expect(chart.monthLabel(3)).toBe('2027-03');
    expect(chart.nearestT(chart.plotLeft - 50)).toBe(0);
    expect(chart.nearestT(chart.plotRight + 50)).toBe(24);
  });

  it('draws no end label or baseline marker for a plan not paid off within 50 years', () => {
    const chart = buildDebtChart(
      [
        {
          key: 'avalanche',
          endText: 'Avalanche',
          projections: projections('2026-12', ['900', '950']),
          payoffMonth: null,
        },
      ],
      { months: 600, total_interest: MDL('10.00'), payoff_month: null },
      SIZE,
      tick,
    );
    expect(chart.series[0].endLabel).toBeNull();
    expect(chart.baseline).toBeNull();
    expect(chart.lastT).toBe(1);
  });
});
