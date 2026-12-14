import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { RepaymentPlanResponse, RepaymentStrategy } from '../../models/debt-dto';
import { addMonths } from '../../utils/debt-chart-geometry';
import { DebtChart } from './debt-chart';

const MDL = (amount: string) => ({ amount, currency: 'MDL' });

function plan(
  strategy: RepaymentStrategy,
  balances: readonly string[],
  payoffMonth: string | null,
): RepaymentPlanResponse {
  return {
    strategy,
    plan_currency: 'MDL',
    summary: { months: balances.length, total_interest: MDL('10.00'), payoff_month: payoffMonth },
    baseline: { months: 25, total_interest: MDL('90.00'), payoff_month: '2028-12' },
    interest_saved: MDL('80.00'),
    months_saved: 21,
    loan_summaries: [],
    projections: balances.map((balance, t) => ({
      month_index: t,
      year_month: addMonths('2026-12', t),
      loans: [],
      total_payment: MDL('0.00'),
      total_interest: MDL('0.00'),
      total_remaining_balance: MDL(balance),
    })),
    excluded_loans: [],
    exchange_rates: [],
  };
}

describe('DebtChart', () => {
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({ imports: [DebtChart] }).compileComponents();
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  async function open(
    snowballPayoff: string | null = '2027-03',
  ): Promise<{ fixture: ComponentFixture<DebtChart>; el: HTMLElement; svg: SVGSVGElement }> {
    const fixture = TestBed.createComponent(DebtChart);
    fixture.componentRef.setInput(
      'avalanche',
      plan('avalanche', ['900.00', '400.00', '0.00'], '2027-02'),
    );
    fixture.componentRef.setInput(
      'snowball',
      plan('snowball', ['900.00', '500.00', '100.00', '0.00'], snowballPayoff),
    );
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, svg: el.querySelector<SVGSVGElement>('[data-testid="debt-chart"]')! };
  }

  async function key(fixture: ComponentFixture<DebtChart>, svg: SVGSVGElement, name: string) {
    svg.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    await fixture.whenStable();
  }

  const live = (el: HTMLElement) =>
    el.querySelector('[data-testid="debt-chart-live"]')?.textContent ?? '';

  it('names both payoffs and the baseline for screen readers and at the line ends', async () => {
    const { el, svg } = await open();
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toContain('2027-02');
    expect(svg.getAttribute('aria-label')).toContain('2027-03');
    expect(svg.getAttribute('aria-label')).toContain('2028-12');
    expect(el.querySelector('[data-end-label="avalanche"]')?.textContent?.trim()).toBe(
      'Avalanche 2027-02',
    );
    expect(el.querySelector('[data-testid="debt-chart-baseline"]')?.textContent).toContain(
      '2028-12',
    );
  });

  it('says "not within 50 years" and draws no end label for a plan that never pays off', async () => {
    const { el, svg } = await open(null);
    expect(svg.getAttribute('aria-label')).toContain(i18n.t('planner.notWithin50'));
    expect(el.querySelector('[data-end-label="snowball"]')).toBeNull();
  });

  it('moves the readout with the keyboard and announces each month', async () => {
    const { fixture, el, svg } = await open();
    await key(fixture, svg, 'Home');
    expect(live(el)).toContain('2026-12');

    await key(fixture, svg, 'ArrowRight');
    expect(live(el)).toContain('2027-01');
    expect(live(el)).toContain('400.00');
    expect(live(el)).toContain('500.00');

    // PageDown jumps a year; past its payoff a strategy reads 0.00.
    await key(fixture, svg, 'PageDown');
    expect(live(el)).toContain('2028-01');
    expect(live(el)).toContain('Avalanche 0.00');

    // End is the last month (the baseline payoff); the arrows clamp there.
    await key(fixture, svg, 'End');
    await key(fixture, svg, 'ArrowRight');
    expect(live(el)).toContain('2028-12');
    await key(fixture, svg, 'ArrowLeft');
    expect(live(el)).toContain('2028-11');

    await key(fixture, svg, 'Escape');
    expect(el.querySelector('[data-testid="debt-chart-readout"]')).toBeNull();
    expect(live(el)).toBe('');
  });

  it('ignores other keys and clears the readout when focus leaves', async () => {
    const { fixture, el, svg } = await open();
    await key(fixture, svg, 'Enter');
    expect(el.querySelector('[data-testid="debt-chart-readout"]')).toBeNull();

    await key(fixture, svg, 'End');
    expect(el.querySelector('[data-testid="debt-chart-readout"]')).not.toBeNull();
    svg.dispatchEvent(new FocusEvent('blur'));
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="debt-chart-readout"]')).toBeNull();
  });
});
