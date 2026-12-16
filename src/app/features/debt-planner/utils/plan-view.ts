import { ApiHttpError } from '../../../core/http/models/api-http-error';
import type { LoanPayoffSummary, MonthlyProjection } from '../models/debt-dto';
import { addDecimals, isDecimalGreater } from './loan-policy';

/** One month of the plan; amounts are the server's decimal strings, `principal` is derived. */
export interface PlanMonth {
  readonly yearMonth: string;
  readonly payment: string;
  readonly interest: string;
  readonly principal: string;
  readonly remaining: string;
  /** Loans whose balance reached zero this month. */
  readonly paidOffLoanIds: readonly string[];
}

/** A calendar year of the plan (UI-5: year rows that open to months). */
export interface PlanYear {
  readonly year: string;
  readonly payment: string;
  readonly interest: string;
  readonly principal: string;
  /** Left to pay at the end of the year's last projected month. */
  readonly remaining: string;
  readonly paidOffLoanIds: readonly string[];
  readonly months: readonly PlanMonth[];
}

function toMonth(projection: MonthlyProjection): PlanMonth {
  return {
    yearMonth: projection.year_month,
    payment: projection.total_payment.amount,
    interest: projection.total_interest.amount,
    principal: addDecimals(projection.total_payment.amount, projection.total_interest.amount, -1),
    remaining: projection.total_remaining_balance.amount,
    paidOffLoanIds: projection.loans
      .filter(
        (entry) =>
          isDecimalGreater(entry.starting_balance.amount, '0') &&
          !isDecimalGreater(entry.ending_balance.amount, '0'),
      )
      .map((entry) => entry.loan_id),
  };
}

/** Groups the monthly projections by year; sums are exact (`bigint` units, rules §4). */
export function groupProjectionsByYear(projections: readonly MonthlyProjection[]): PlanYear[] {
  const years: PlanYear[] = [];
  let current: PlanMonth[] = [];
  const flush = (): void => {
    if (current.length === 0) {
      return;
    }
    const sum = (pick: (month: PlanMonth) => string): string =>
      current.reduce((total, month) => addDecimals(total, pick(month)), '0');
    years.push({
      year: current[0].yearMonth.slice(0, 4),
      payment: sum((month) => month.payment),
      interest: sum((month) => month.interest),
      principal: sum((month) => month.principal),
      remaining: current[current.length - 1].remaining,
      paidOffLoanIds: current.flatMap((month) => month.paidOffLoanIds),
      months: current,
    });
    current = [];
  };
  for (const projection of projections) {
    const month = toMonth(projection);
    if (current.length > 0 && current[0].yearMonth.slice(0, 4) !== month.yearMonth.slice(0, 4)) {
      flush();
    }
    current.push(month);
  }
  flush();
  return years;
}

/** Payoff order: earliest payoff first, loans still open after 600 months last (`LN-38`). */
export function sortByPayoff(
  summaries: readonly LoanPayoffSummary[],
): readonly LoanPayoffSummary[] {
  const rank = (summary: LoanPayoffSummary): number =>
    summary.payoff_month_index ?? Number.MAX_SAFE_INTEGER;
  return [...summaries].sort((a, b) => rank(a) - rank(b));
}

/** `missing_pairs` of a `422 EXCHANGE_RATE_UNAVAILABLE` problem, e.g. `["USD/MDL"]`. */
export function missingExchangePairs(err: unknown): readonly string[] | null {
  return problemMissingPairs(err, 'EXCHANGE_RATE_UNAVAILABLE');
}

/** `missing_pairs` of a `422 EXTRA_BUDGET_REQUIRED` problem when budget TDS cannot be derived. */
export function extraBudgetRequiredPairs(err: unknown): readonly string[] | null {
  return problemMissingPairs(err, 'EXTRA_BUDGET_REQUIRED');
}

function problemMissingPairs(err: unknown, code: string): readonly string[] | null {
  if (!(err instanceof ApiHttpError) || err.code !== code) {
    return null;
  }
  const pairs = (err.problem as { readonly missing_pairs?: unknown } | null)?.missing_pairs;
  return Array.isArray(pairs) ? pairs.filter((pair): pair is string => typeof pair === 'string') : [];
}
