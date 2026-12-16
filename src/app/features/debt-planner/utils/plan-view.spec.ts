import { HttpErrorResponse } from '@angular/common/http';
import { ApiHttpError } from '../../../core/http/models/api-http-error';
import type { LoanPayoffSummary, MonthlyProjection } from '../models/debt-dto';
import {
  extraBudgetRequiredPairs,
  groupProjectionsByYear,
  missingExchangePairs,
  sortByPayoff,
} from './plan-view';

const m = (amount: string) => ({ amount, currency: 'MDL' });

function projection(
  index: number,
  yearMonth: string,
  payment: string,
  interest: string,
  remaining: string,
  loans: MonthlyProjection['loans'] = [],
): MonthlyProjection {
  return {
    month_index: index,
    year_month: yearMonth,
    loans,
    total_payment: m(payment),
    total_interest: m(interest),
    total_remaining_balance: m(remaining),
  };
}

function entry(loanId: string, start: string, end: string): MonthlyProjection['loans'][number] {
  return {
    loan_id: loanId,
    starting_balance: m(start),
    interest: m('0.00'),
    principal: m('0.00'),
    payment: m('0.00'),
    ending_balance: m(end),
  };
}

describe('plan-view', () => {
  it('groups months by year with exact sums and the last month as what is left', () => {
    const years = groupProjectionsByYear([
      projection(0, '2026-11', '100.10', '10.20', '900.00'),
      projection(1, '2026-12', '100.20', '10.10', '800.00', [entry('card', '50.00', '0.00')]),
      projection(2, '2027-01', '0.30', '0.10', '0.00', [entry('car', '0.20', '0.00'), entry('card', '0.00', '0.00')]),
    ]);
    expect(years.map((year) => year.year)).toEqual(['2026', '2027']);
    expect(years[0]).toMatchObject({
      payment: '200.30',
      interest: '20.30',
      principal: '180.00',
      remaining: '800.00',
      paidOffLoanIds: ['card'],
    });
    expect(years[0].months.map((month) => month.yearMonth)).toEqual(['2026-11', '2026-12']);
    // Server strings stay as sent on month rows.
    expect(years[0].months[0].payment).toBe('100.10');
    // A loan already at zero does not count as paid off again.
    expect(years[1].paidOffLoanIds).toEqual(['car']);
    expect(years[1].principal).toBe('0.20');
  });

  it('orders loans by payoff month and puts loans open after 600 months last', () => {
    const summary = (loanId: string, index: number | null) =>
      ({ loan_id: loanId, payoff_month_index: index }) as LoanPayoffSummary;
    expect(
      sortByPayoff([summary('a', null), summary('b', 40), summary('c', 3)]).map((s) => s.loan_id),
    ).toEqual(['c', 'b', 'a']);
  });

  it('reads missing_pairs only from EXCHANGE_RATE_UNAVAILABLE', () => {
    const error = (code: string, extra: Record<string, unknown> = {}) =>
      new ApiHttpError({
        status: 422,
        code,
        localizedMessage: 'x',
        problem: { type: 't', title: 't', status: 422, detail: 'd', code, ...extra },
        cause: new HttpErrorResponse({ status: 422 }),
      });
    expect(missingExchangePairs(error('EXCHANGE_RATE_UNAVAILABLE', { missing_pairs: ['USD/MDL', 7] }))).toEqual([
      'USD/MDL',
    ]);
    expect(missingExchangePairs(error('EXCHANGE_RATE_UNAVAILABLE'))).toEqual([]);
    expect(missingExchangePairs(error('INVALID_JSON'))).toBeNull();
    expect(missingExchangePairs(new Error('x'))).toBeNull();
  });

  it('reads missing_pairs only from EXTRA_BUDGET_REQUIRED', () => {
    const error = (code: string, extra: Record<string, unknown> = {}) =>
      new ApiHttpError({
        status: 422,
        code,
        localizedMessage: 'x',
        problem: { type: 't', title: 't', status: 422, detail: 'd', code, ...extra },
        cause: new HttpErrorResponse({ status: 422 }),
      });
    expect(extraBudgetRequiredPairs(error('EXTRA_BUDGET_REQUIRED', { missing_pairs: ['EUR/MDL'] }))).toEqual([
      'EUR/MDL',
    ]);
    expect(extraBudgetRequiredPairs(error('EXTRA_BUDGET_REQUIRED'))).toEqual([]);
    expect(extraBudgetRequiredPairs(error('EXCHANGE_RATE_UNAVAILABLE'))).toBeNull();
  });
});
