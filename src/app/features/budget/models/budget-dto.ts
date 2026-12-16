import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../../core/http/utils/response-schema';
import { MoneySchema } from '../../../shared/models/financial-schema';

/**
 * Wire contracts of `budget_service` (api-design.md §2.7).
 *
 * Responses are Zod schemas (ADR-0025 rule 17): unknown keys are stripped, extensible enums keep
 * unknown server values as `UnknownWireValue`, and money stays decimal strings.
 */

// ─── Enums ───────────────────────────────────────────────────────────────────

export const BUDGET_STATUSES = ['draft', 'active'] as const;
export type BudgetStatus = (typeof BUDGET_STATUSES)[number];

export const ENVELOPE_KINDS = ['committed', 'discretionary'] as const;
export type EnvelopeKind = (typeof ENVELOPE_KINDS)[number];

// ─── Response Schemas ────────────────────────────────────────────────────────

export const BudgetEnvelopeResponseSchema = z.object({
  id: z.string(),
  kind: extensibleEnum(ENVELOPE_KINDS),
  category_id: z.string(),
  limit_amount: MoneySchema,
  order_index: z.number(),
  alert_threshold_percent: z.number(),
  spent: MoneySchema,
  remaining: MoneySchema,
  alert_reached: z.boolean(),
  spent_incomplete: z.boolean(),
  missing_pairs: z.array(z.string()),
});
export type BudgetEnvelopeResponse = WireType<typeof BudgetEnvelopeResponseSchema>;

export const BudgetLoanPaymentsSchema = z.object({
  amount: MoneySchema,
  spent: MoneySchema,
});
export type BudgetLoanPayments = WireType<typeof BudgetLoanPaymentsSchema>;

export const BudgetResponseSchema = z.object({
  id: z.string(),
  family_id: z.string(),
  year_month: z.string(),
  status: extensibleEnum(BUDGET_STATUSES),
  total_income_expected: MoneySchema,
  envelopes: z.array(BudgetEnvelopeResponseSchema),
  loan_payments: BudgetLoanPaymentsSchema,
  total_committed: MoneySchema,
  total_discretionary_limit: MoneySchema,
  total_spent: MoneySchema,
  spent_incomplete: z.boolean(),
  missing_pairs: z.array(z.string()),
  true_disposable_surplus: z.nullable(MoneySchema),
  surplus_missing_pairs: z.array(z.string()),
  created_at: z.string(),
  created_by: z.string(),
  approved_at: z.nullable(z.string()),
  approved_by: z.nullable(z.string()),
});
export type BudgetResponse = WireType<typeof BudgetResponseSchema>;

// ─── Requests ────────────────────────────────────────────────────────────────

interface MoneyInput {
  readonly amount: string;
  readonly currency: string;
}

export interface EnvelopeInput {
  readonly kind: EnvelopeKind;
  readonly category_id: string;
  readonly limit_amount: MoneyInput;
  readonly order_index: number;
  readonly alert_threshold_percent?: number | null;
}

export interface PutBudgetEnvelopesRequest {
  readonly total_income_expected: MoneyInput;
  readonly envelopes: readonly EnvelopeInput[];
}

// ─── Parsers ─────────────────────────────────────────────────────────────────

export const parseBudgetResponse = responseParser(BudgetResponseSchema, 'BudgetResponse');
