import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../../core/http/utils/response-schema';
import { MoneySchema } from '../../../shared/models/financial-schema';
import { cursorPageSchema } from '../../../shared/utils/cursor-page-schema';

/**
 * Wire contracts of `debt_planner_service` (api-design.md §2.5.1).
 *
 * Responses are Zod schemas, the single definition of each type (ADR-0025 rule 17, the Sprint 5
 * pilot `S5-P0-12`): unknown keys are stripped, enums the server may extend parse tolerantly, money
 * stays decimal strings. Requests stay plain interfaces; the client builds them.
 */

// ─── Enums ───────────────────────────────────────────────────────────────────

export const LOAN_STATUSES = ['active', 'paused', 'paid_off'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const PAYMENT_PURPOSES = ['installment', 'extra'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

/** `failed` means the reconciliation sweep gave up after 8 republishes (`LN-51`). */
export const LEDGER_STATUSES = ['pending', 'ledgerized', 'failed'] as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];

/** `linked_account`: the balance is derived from a linked credit card (`LN-25`, Sprint 5). */
export const BALANCE_SOURCES = ['manual', 'linked_account'] as const;
export type BalanceSource = (typeof BALANCE_SOURCES)[number];

export const REPAYMENT_STRATEGIES = ['avalanche', 'snowball'] as const;
export type RepaymentStrategy = (typeof REPAYMENT_STRATEGIES)[number];

export const EXCLUDED_LOAN_STATUSES = ['paused', 'paid_off', 'deleted'] as const;
export type ExcludedLoanStatus = (typeof EXCLUDED_LOAN_STATUSES)[number];

/** How the planner's `extra_budget` was supplied (`LN-63`, Sprint 6 B4). */
export const EXTRA_BUDGET_SOURCES = ['request', 'budget_active', 'budget_draft'] as const;
export type ExtraBudgetSource = (typeof EXTRA_BUDGET_SOURCES)[number];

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

// ─── Loan kinds ──────────────────────────────────────────────────────────────

export const LoanKindResponseSchema = z.object({
  id: z.string(),
  family_id: z.nullable(z.string()),
  is_system: z.boolean(),
  code: z.string(),
  name: z.string(),
  deleted_at: z.nullable(z.string()),
});
export type LoanKindResponse = WireType<typeof LoanKindResponseSchema>;

export const ListLoanKindsResponseSchema = z.object({ items: z.array(LoanKindResponseSchema) });
export type ListLoanKindsResponse = WireType<typeof ListLoanKindsResponseSchema>;

export interface LoanKindRequest {
  readonly name: string;
}

// ─── Loans ───────────────────────────────────────────────────────────────────

export const LoanResponseSchema = z.object({
  id: z.string(),
  family_id: z.string(),
  name: z.string(),
  lender: z.nullable(z.string()),
  loan_kind_id: z.string(),
  loan_kind_name: z.string(),
  principal: MoneySchema,
  current_balance: MoneySchema,
  /** Decimal percent string, e.g. `"24.99"`; never multiplied in JS. */
  annual_interest_rate_percent: z.string(),
  monthly_payment: MoneySchema,
  next_payment_date: z.string(),
  /** 1..31; the actual date is `min(payment_due_day, last day of month)` (`LN-49`). */
  payment_due_day: z.number(),
  opened_date: z.string(),
  expected_payoff_date: z.nullable(z.string()),
  status: extensibleEnum(LOAN_STATUSES),
  /** The credit card the balance is derived from (ADR-0014, `LN-22`); `null` for a manual loan. */
  linked_account_id: z.nullable(z.string()),
  balance_source: extensibleEnum(BALANCE_SOURCES),
  linked_insurance_count: z.number(),
  created_at: z.string(),
  deleted_at: z.nullable(z.string()),
});
export type LoanResponse = WireType<typeof LoanResponseSchema>;

export const SuggestedNextPaymentSchema = z.object({
  amount: MoneySchema,
  principal_portion: MoneySchema,
  interest_portion: MoneySchema,
});
export type SuggestedNextPayment = WireType<typeof SuggestedNextPaymentSchema>;

export const LoanDetailResponseSchema = z.extend(LoanResponseSchema, {
  /** `null` when the loan is paid off or its balance is zero. */
  suggested_next_payment: z.nullable(SuggestedNextPaymentSchema),
});
export type LoanDetailResponse = WireType<typeof LoanDetailResponseSchema>;

export const ListLoansResponseSchema = z.object({ items: z.array(LoanResponseSchema) });
export type ListLoansResponse = WireType<typeof ListLoansResponseSchema>;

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
  /** Required for a manual loan; must be absent with `linked_account_id` (`LN-57`). */
  readonly current_balance?: MoneyInput;
  /** Registers and links a `credit_card` loan in one step (`LN-57`). */
  readonly linked_account_id?: string;
  readonly annual_interest_rate_percent: string;
  readonly monthly_payment: MoneyInput;
  readonly next_payment_date: string;
  readonly payment_due_day?: number | null;
  readonly opened_date: string;
  readonly expected_payoff_date?: string | null;
}

/** `POST /loans/{id}/link` (`LN-22`). */
export interface LinkLoanRequest {
  readonly account_id: string;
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

// ─── Payments ────────────────────────────────────────────────────────────────

export const LoanPaymentResponseSchema = z.object({
  id: z.string(),
  loan_id: z.string(),
  paid_date: z.string(),
  amount: MoneySchema,
  principal_portion: MoneySchema,
  interest_portion: MoneySchema,
  remaining_balance: MoneySchema,
  source_account_id: z.string(),
  /** The linked card the payment went into (`LN-26`); `null` for a manual loan's payment. */
  destination_account_id: z.nullable(z.string()),
  /** What left a payer account in another currency, in its currency (`LN-55`); else `null`. */
  source_amount: z.nullable(MoneySchema),
  recorded_by: z.string(),
  purpose: extensibleEnum(PAYMENT_PURPOSES),
  ledger_status: extensibleEnum(LEDGER_STATUSES),
  linked_transaction_id: z.nullable(z.string()),
  reversed_at: z.nullable(z.string()),
  reversed_by: z.nullable(z.string()),
  reversal_transaction_id: z.nullable(z.string()),
  idempotency_key: z.string(),
  created_at: z.string(),
});
export type LoanPaymentResponse = WireType<typeof LoanPaymentResponseSchema>;

export const LoanPaymentPageSchema = cursorPageSchema(LoanPaymentResponseSchema);
export type LoanPaymentPage = WireType<typeof LoanPaymentPageSchema>;

export interface RecordLoanPaymentRequest {
  readonly amount: MoneyInput;
  readonly principal_portion: MoneyInput;
  readonly interest_portion: MoneyInput;
  readonly paid_date: string;
  readonly source_account_id: string;
  /** Required when the payer account is in another currency than the loan, else omitted (`LN-55`). */
  readonly source_amount?: MoneyInput;
  readonly purpose: PaymentPurpose;
  /** Generated once per dialog open and reused on retry. */
  readonly idempotency_key: string;
}

// ─── Exchange rate (`GET /exchange-rates`, ledger_service, `FX-07`) ────────

export const EXCHANGE_RATE_PROVIDERS = ['bnm', 'ecb'] as const;

/** `1 quote_currency = rate base_currency`, the `FX-04` lookup for a date. */
export const ExchangeRateResponseSchema = z.object({
  base_currency: z.string(),
  quote_currency: z.string(),
  /** Decimal string, 8 dp. */
  rate: z.string(),
  rate_date: z.string(),
  provider: extensibleEnum(EXCHANGE_RATE_PROVIDERS),
  /** Inverse or cross rate, rounded to 8 dp. */
  is_derived: z.boolean(),
});
export type ExchangeRateResponse = WireType<typeof ExchangeRateResponseSchema>;

// ─── Repayment plan ──────────────────────────────────────────────────────────

export interface GenerateRepaymentPlanRequest {
  readonly strategy: RepaymentStrategy;
  /** Omit or `null` to default from the current UTC month's budget TDS (`LN-63`). */
  readonly extra_budget?: MoneyInput | null;
}

export const PlanSummarySchema = z.object({
  months: z.number(),
  total_interest: MoneySchema,
  /** `YYYY-MM`, or `null` when a loan is still unpaid after 600 months (`LN-38`). */
  payoff_month: z.nullable(z.string()),
});
export type PlanSummary = WireType<typeof PlanSummarySchema>;

export const LoanPayoffSummarySchema = z.object({
  loan_id: z.string(),
  payoff_month: z.nullable(z.string()),
  payoff_month_index: z.nullable(z.number()),
  total_interest: MoneySchema,
  total_paid: MoneySchema,
  remaining_balance: MoneySchema,
  has_negative_amortization: z.boolean(),
  debt_service_cost: MoneySchema,
});
export type LoanPayoffSummary = WireType<typeof LoanPayoffSummarySchema>;

export const LoanMonthEntrySchema = z.object({
  loan_id: z.string(),
  starting_balance: MoneySchema,
  interest: MoneySchema,
  /** Negative under negative amortization. */
  principal: MoneySchema,
  payment: MoneySchema,
  ending_balance: MoneySchema,
});
export type LoanMonthEntry = WireType<typeof LoanMonthEntrySchema>;

export const MonthlyProjectionSchema = z.object({
  month_index: z.number(),
  year_month: z.string(),
  loans: z.array(LoanMonthEntrySchema),
  total_payment: MoneySchema,
  total_interest: MoneySchema,
  total_remaining_balance: MoneySchema,
});
export type MonthlyProjection = WireType<typeof MonthlyProjectionSchema>;

export const ExcludedLoanSchema = z.object({
  loan_id: z.string(),
  status: extensibleEnum(EXCLUDED_LOAN_STATUSES),
});
export type ExcludedLoan = WireType<typeof ExcludedLoanSchema>;

export const PlanExchangeRateSchema = z.object({
  quote_currency: z.string(),
  /** Decimal string. */
  rate: z.string(),
  rate_date: z.string(),
});
export type PlanExchangeRate = WireType<typeof PlanExchangeRateSchema>;

export const RepaymentPlanResponseSchema = z.object({
  /** Echoes the requested strategy, so it is a closed enum. */
  strategy: z.enum(REPAYMENT_STRATEGIES),
  plan_currency: z.string(),
  summary: PlanSummarySchema,
  baseline: PlanSummarySchema,
  interest_saved: MoneySchema,
  months_saved: z.number(),
  loan_summaries: z.array(LoanPayoffSummarySchema),
  projections: z.array(MonthlyProjectionSchema),
  excluded_loans: z.array(ExcludedLoanSchema),
  /** One per foreign loan currency, sorted by `quote_currency`; `1 quote = rate plan_currency`. */
  exchange_rates: z.array(PlanExchangeRateSchema),
});
export type RepaymentPlanResponse = WireType<typeof RepaymentPlanResponseSchema>;

/**
 * A saved plan (`LN-52..54`): the plan as generated plus when, with which budget, and whether the
 * portfolio has changed since (`is_stale`). Both `generate` and `GET ?strategy=` answer it.
 */
export const StoredRepaymentPlanResponseSchema = z.extend(RepaymentPlanResponseSchema, {
  plan_id: z.string(),
  generated_at: z.string(),
  is_stale: z.boolean(),
  extra_budget: MoneySchema,
  extra_budget_source: extensibleEnum(EXTRA_BUDGET_SOURCES),
});
export type StoredRepaymentPlanResponse = WireType<typeof StoredRepaymentPlanResponseSchema>;

// ─── Parsers (`httpResource` `parse` option and write responses) ─────────────

export const parseListLoanKindsResponse = responseParser(
  ListLoanKindsResponseSchema,
  'ListLoanKindsResponse',
);
export const parseLoanKindResponse = responseParser(LoanKindResponseSchema, 'LoanKindResponse');
export const parseListLoansResponse = responseParser(ListLoansResponseSchema, 'ListLoansResponse');
export const parseLoanResponse = responseParser(LoanResponseSchema, 'LoanResponse');
export const parseLoanDetailResponse = responseParser(
  LoanDetailResponseSchema,
  'LoanDetailResponse',
);
export const parseLoanPaymentResponse = responseParser(
  LoanPaymentResponseSchema,
  'LoanPaymentResponse',
);
export const parseLoanPaymentPage = responseParser(LoanPaymentPageSchema, 'LoanPaymentPage');
export const parseExchangeRateResponse = responseParser(
  ExchangeRateResponseSchema,
  'ExchangeRateResponse',
);
export const parseStoredRepaymentPlanResponse = responseParser(
  StoredRepaymentPlanResponseSchema,
  'StoredRepaymentPlanResponse',
);
