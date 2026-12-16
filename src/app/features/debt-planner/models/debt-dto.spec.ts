import {
  LOAN_STATUSES,
  type LoanDetailResponse,
  type MonthlyProjection,
  parseLoanDetailResponse,
  parseLoanPaymentPage,
  parseStoredRepaymentPlanResponse,
  type StoredRepaymentPlanResponse,
} from './debt-dto';
import { InvalidResponseError } from '../../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../../core/http/utils/response-schema';

const MDL = (amount: string) => ({ amount, currency: 'MDL' });

const LOAN: LoanDetailResponse = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Apartment mortgage',
  lender: null,
  loan_kind_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  loan_kind_name: 'Mortgage',
  principal: MDL('500000.00'),
  current_balance: MDL('412300.00'),
  annual_interest_rate_percent: '8.5',
  monthly_payment: MDL('4950.00'),
  next_payment_date: '2027-01-05',
  payment_due_day: 5,
  opened_date: '2019-03-05',
  expected_payoff_date: null,
  status: 'active',
  linked_account_id: null,
  balance_source: 'manual',
  linked_insurance_count: 0,
  created_at: '2019-03-05T00:00:00Z',
  deleted_at: null,
  suggested_next_payment: null,
};

/** A plan with `loans` loans over `months` months (`LN-38` caps a plan at 600). */
function plan(loans: number, months: number): StoredRepaymentPlanResponse {
  const loanIds = Array.from({ length: loans }, (_, i) => `loan-${i}`);
  const projections: MonthlyProjection[] = Array.from({ length: months }, (_, m) => ({
    month_index: m + 1,
    year_month: `20${27 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`,
    loans: loanIds.map((loan_id) => ({
      loan_id,
      starting_balance: MDL('100000.00'),
      interest: MDL('708.33'),
      principal: MDL('4241.67'),
      payment: MDL('4950.00'),
      ending_balance: MDL('95758.33'),
    })),
    total_payment: MDL('19800.00'),
    total_interest: MDL('2833.32'),
    total_remaining_balance: MDL('383033.32'),
  }));
  const summary = { months, total_interest: MDL('120000.00'), payoff_month: '2037-01' };
  return {
    strategy: 'avalanche',
    plan_currency: 'MDL',
    summary,
    baseline: { ...summary, months: months + 10 },
    interest_saved: MDL('5400.00'),
    months_saved: 10,
    loan_summaries: loanIds.map((loan_id) => ({
      loan_id,
      payoff_month: '2037-01',
      payoff_month_index: months,
      total_interest: MDL('30000.00'),
      total_paid: MDL('130000.00'),
      remaining_balance: MDL('0.00'),
      has_negative_amortization: false,
      debt_service_cost: MDL('4950.00'),
    })),
    projections,
    excluded_loans: [],
    exchange_rates: [],
    plan_id: '019b0000-0000-7000-8000-000000000001',
    generated_at: '2026-12-11T09:14:03Z',
    is_stale: false,
    extra_budget: MDL('3000.00'),
    extra_budget_source: 'request',
  };
}

function medianParseMs(raw: unknown, runs: number): number {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const copy: unknown = JSON.parse(JSON.stringify(raw));
    const start = performance.now();
    parseStoredRepaymentPlanResponse(copy);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)];
}

describe('debt-planner response schemas (Zod pilot, S5-P0-12)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('parses a loan detail and strips fields this client does not know yet', () => {
    const parsed = parseLoanDetailResponse({
      ...LOAN,
      linked_account_id: null,
      future_field: { nested: true },
    });

    expect(parsed).toEqual(LOAN);
  });

  it('accepts the Sprint 5 balance source and keeps an unknown loan status for the UI fallback', () => {
    const linked = parseLoanDetailResponse({ ...LOAN, balance_source: 'linked_account' });
    const future = parseLoanDetailResponse({ ...LOAN, status: 'in_collection' });

    expect(linked.balance_source).toBe('linked_account');
    expect(future.status).toBe('in_collection');
    expect(knownWireValue(LOAN_STATUSES, future.status)).toBeNull();
  });

  it('keeps money as decimal strings and rejects a numeric amount', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(parseLoanDetailResponse(LOAN).current_balance.amount).toBe('412300.00');
    expect(() =>
      parseLoanDetailResponse({ ...LOAN, current_balance: { amount: 412300, currency: 'MDL' } }),
    ).toThrow(InvalidResponseError);
  });

  it('rejects a payment page without its cursor fields', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(parseLoanPaymentPage({ items: [], next_cursor: null, has_more: false }).items).toEqual(
      [],
    );
    expect(() => parseLoanPaymentPage({ items: [] })).toThrow(InvalidResponseError);
  });

  it('parses a typical plan in under 1 ms and the 600-month, 4-loan worst case in under 50 ms', () => {
    const typical = plan(3, 60);
    const worst = plan(4, 600);

    expect(parseStoredRepaymentPlanResponse(worst)).toEqual(worst);
    // Medians, so one slow run on a busy CI machine does not fail the gate. The U0 notes record the
    // measured numbers; the bounds here only catch a regression of an order of magnitude.
    expect(medianParseMs(typical, 21)).toBeLessThan(1);
    expect(medianParseMs(worst, 11)).toBeLessThan(50);
  });
});
