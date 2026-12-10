import type {
  NonNegativeMoneyDto,
  PositiveMoneyDto,
  SignedMoneyDto,
} from '../../../shared/models/financial';

/** Wire contracts of `debt_planner_service` (api-design.md §2.5.1). */

export type LoanStatus = 'active' | 'paused' | 'paid_off';

export type PaymentPurpose = 'installment' | 'extra';

/** `failed` means the reconciliation sweep gave up after 8 republishes (`LN-51`). */
export type LedgerStatus = 'pending' | 'ledgerized' | 'failed';

export type RepaymentStrategy = 'avalanche' | 'snowball';

export type ExcludedLoanStatus = 'paused' | 'paid_off' | 'deleted';

/** Codes of the 11 seeded system loan kinds; family kinds use `custom_<12 hex>`. */
export const SYSTEM_LOAN_KIND_CODES = [
  'mortgage',
  'car_loan',
  'personal_loan',
  'credit_card',
  'student_loan',
  'medical_debt',
  'payday_loan',
  'heloc',
  'business_loan',
  'family_loan',
  'other',
] as const;

export type SystemLoanKindCode = (typeof SYSTEM_LOAN_KIND_CODES)[number];

export interface LoanKindResponse {
  readonly id: string;
  readonly family_id: string | null;
  readonly is_system: boolean;
  readonly code: string;
  readonly name: string;
  readonly deleted_at: string | null;
}

export interface ListLoanKindsResponse {
  readonly items: readonly LoanKindResponse[];
}

export interface LoanKindRequest {
  readonly name: string;
}

export interface LoanResponse {
  readonly id: string;
  readonly family_id: string;
  readonly name: string;
  readonly lender: string | null;
  readonly loan_kind_id: string;
  readonly loan_kind_name: string;
  readonly principal: PositiveMoneyDto;
  readonly current_balance: NonNegativeMoneyDto;
  /** Decimal percent string, e.g. `"24.99"`; never multiplied in JS. */
  readonly annual_interest_rate_percent: string;
  readonly monthly_payment: PositiveMoneyDto;
  readonly next_payment_date: string;
  /** 1..31; the actual date is `min(payment_due_day, last day of month)` (`LN-49`). */
  readonly payment_due_day: number;
  readonly opened_date: string;
  readonly expected_payoff_date: string | null;
  readonly status: LoanStatus;
  /** Always `"manual"` in Sprint 4; `"linked_account"` arrives in Sprint 5. */
  readonly balance_source: 'manual';
  readonly created_at: string;
  readonly deleted_at: string | null;
}

export interface SuggestedNextPayment {
  readonly amount: NonNegativeMoneyDto;
  readonly principal_portion: NonNegativeMoneyDto;
  readonly interest_portion: NonNegativeMoneyDto;
}

export interface LoanDetailResponse extends LoanResponse {
  /** `null` when the loan is paid off or its balance is zero. */
  readonly suggested_next_payment: SuggestedNextPayment | null;
}

export interface ListLoansResponse {
  readonly items: readonly LoanResponse[];
}

/** Money fields are decimal strings in the loan currency. */
interface MoneyInput {
  readonly amount: string;
  readonly currency: string;
}

export interface RegisterLoanRequest {
  readonly name: string;
  readonly lender?: string | null;
  readonly loan_kind_id: string;
  readonly principal: MoneyInput;
  readonly current_balance: MoneyInput;
  readonly annual_interest_rate_percent: string;
  readonly monthly_payment: MoneyInput;
  readonly next_payment_date: string;
  readonly payment_due_day?: number | null;
  readonly opened_date: string;
  readonly expected_payoff_date?: string | null;
}

/** `principal`, currency and `opened_date` are immutable after registration. */
export interface UpdateLoanRequest {
  readonly name: string;
  readonly lender?: string | null;
  readonly loan_kind_id: string;
  readonly annual_interest_rate_percent: string;
  readonly monthly_payment: MoneyInput;
  readonly next_payment_date: string;
  readonly payment_due_day?: number | null;
  readonly expected_payoff_date?: string | null;
  readonly status: LoanStatus;
}

export interface LoanPaymentResponse {
  readonly id: string;
  readonly loan_id: string;
  readonly paid_date: string;
  readonly amount: PositiveMoneyDto;
  readonly principal_portion: NonNegativeMoneyDto;
  readonly interest_portion: NonNegativeMoneyDto;
  readonly remaining_balance: NonNegativeMoneyDto;
  readonly source_account_id: string;
  readonly recorded_by: string;
  readonly purpose: PaymentPurpose;
  readonly ledger_status: LedgerStatus;
  readonly linked_transaction_id: string | null;
  readonly reversed_at: string | null;
  readonly reversed_by: string | null;
  readonly reversal_transaction_id: string | null;
  readonly idempotency_key: string;
  readonly created_at: string;
}

export interface RecordLoanPaymentRequest {
  readonly amount: MoneyInput;
  readonly principal_portion: MoneyInput;
  readonly interest_portion: MoneyInput;
  readonly paid_date: string;
  readonly source_account_id: string;
  readonly purpose: PaymentPurpose;
  /** Generated once per dialog open and reused on retry. */
  readonly idempotency_key: string;
}

export interface GenerateRepaymentPlanRequest {
  readonly strategy: RepaymentStrategy;
  readonly extra_budget: MoneyInput;
}

export interface PlanSummary {
  readonly months: number;
  readonly total_interest: NonNegativeMoneyDto;
  /** `YYYY-MM`, or `null` when a loan is still unpaid after 600 months (`LN-38`). */
  readonly payoff_month: string | null;
}

export interface LoanPayoffSummary {
  readonly loan_id: string;
  readonly payoff_month: string | null;
  readonly payoff_month_index: number | null;
  readonly total_interest: NonNegativeMoneyDto;
  readonly total_paid: NonNegativeMoneyDto;
  readonly remaining_balance: NonNegativeMoneyDto;
  readonly has_negative_amortization: boolean;
}

export interface LoanMonthEntry {
  readonly loan_id: string;
  readonly starting_balance: NonNegativeMoneyDto;
  readonly interest: NonNegativeMoneyDto;
  /** Negative under negative amortization. */
  readonly principal: SignedMoneyDto;
  readonly payment: NonNegativeMoneyDto;
  readonly ending_balance: NonNegativeMoneyDto;
}

export interface MonthlyProjection {
  readonly month_index: number;
  readonly year_month: string;
  readonly loans: readonly LoanMonthEntry[];
  readonly total_payment: NonNegativeMoneyDto;
  readonly total_interest: NonNegativeMoneyDto;
  readonly total_remaining_balance: NonNegativeMoneyDto;
}

export interface ExcludedLoan {
  readonly loan_id: string;
  readonly status: ExcludedLoanStatus;
}

export interface RepaymentPlanResponse {
  readonly strategy: RepaymentStrategy;
  readonly plan_currency: string;
  readonly summary: PlanSummary;
  readonly baseline: PlanSummary;
  readonly interest_saved: SignedMoneyDto;
  readonly months_saved: number;
  readonly loan_summaries: readonly LoanPayoffSummary[];
  readonly projections: readonly MonthlyProjection[];
  readonly excluded_loans: readonly ExcludedLoan[];
}
