import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../../core/http/utils/response-schema';
import { MoneySchema } from '../../../shared/models/financial-schema';
import { cursorPageSchema } from '../../../shared/utils/cursor-page-schema';

/**
 * Wire contracts of `recurring_service` (api-design.md §2.6).
 *
 * Responses are Zod schemas (ADR-0025 rule 17): unknown keys are stripped, extensible enums keep
 * unknown server values as `UnknownWireValue`, and money stays decimal strings.
 */

// ─── Enums ───────────────────────────────────────────────────────────────────

export const RECURRING_KINDS = ['utility', 'subscription', 'insurance', 'rent', 'other'] as const;
export type RecurringKind = (typeof RECURRING_KINDS)[number];

export const PAYMENT_FREQUENCIES = ['monthly', 'quarterly', 'annual', 'irregular'] as const;
export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number];

/** `failed` means the reconciliation sweep gave up after 8 republishes (`RC-34`). */
export const RECURRING_LEDGER_STATUSES = ['pending', 'ledgerized', 'failed'] as const;
export type RecurringLedgerStatus = (typeof RECURRING_LEDGER_STATUSES)[number];

// ─── Schedules & Recurring Items ─────────────────────────────────────────────

export const FrequencyConfigSchema = z.object({
  due_day: z.union([z.number(), z.literal('last')]),
  anchor_month: z.optional(z.nullable(z.number())),
});
export type FrequencyConfig = WireType<typeof FrequencyConfigSchema>;

export const RecurringPaymentResponseSchema = z.object({
  id: z.string(),
  family_id: z.string(),
  name: z.string(),
  kind: extensibleEnum(RECURRING_KINDS),
  amount: MoneySchema,
  is_variable_amount: z.boolean(),
  frequency: extensibleEnum(PAYMENT_FREQUENCIES),
  frequency_config: z.nullable(FrequencyConfigSchema),
  next_due_date: z.nullable(z.string()),
  monthly_share: MoneySchema,
  payment_account_id: z.string(),
  category_id: z.string(),
  linked_loan_id: z.nullable(z.string()),
  is_active: z.boolean(),
  notes: z.nullable(z.string()),
  created_at: z.string(),
  deleted_at: z.nullable(z.string()),
});
export type RecurringPaymentResponse = WireType<typeof RecurringPaymentResponseSchema>;

export const ListRecurringPaymentsResponseSchema = z.object({
  items: z.array(RecurringPaymentResponseSchema),
});
export type ListRecurringPaymentsResponse = WireType<typeof ListRecurringPaymentsResponseSchema>;

// ─── Records ─────────────────────────────────────────────────────────────────

export const RecurringPaymentRecordResponseSchema = z.object({
  id: z.string(),
  recurring_payment_id: z.string(),
  actual_amount: MoneySchema,
  paid_date: z.string(),
  payment_account_id: z.string(),
  category_id: z.string(),
  recorded_by: z.string(),
  prev_next_due_date: z.nullable(z.string()),
  ledger_status: extensibleEnum(RECURRING_LEDGER_STATUSES),
  linked_transaction_id: z.nullable(z.string()),
  reversed_at: z.nullable(z.string()),
  reversed_by: z.nullable(z.string()),
  reversal_transaction_id: z.nullable(z.string()),
  idempotency_key: z.string(),
  created_at: z.string(),
});
export type RecurringPaymentRecordResponse = WireType<typeof RecurringPaymentRecordResponseSchema>;

export const RecurringPaymentRecordPageSchema = cursorPageSchema(
  RecurringPaymentRecordResponseSchema,
);
export type RecurringPaymentRecordPage = WireType<typeof RecurringPaymentRecordPageSchema>;

// ─── Requests ────────────────────────────────────────────────────────────────

interface MoneyInput {
  readonly amount: string;
  readonly currency: string;
}

export interface FrequencyConfigInput {
  readonly due_day: number | 'last';
  readonly anchor_month?: number | null;
}

export interface CreateRecurringPaymentRequest {
  readonly name: string;
  readonly kind: RecurringKind;
  readonly amount: MoneyInput;
  readonly is_variable_amount: boolean;
  readonly frequency: PaymentFrequency;
  readonly frequency_config?: FrequencyConfigInput | null;
  readonly payment_account_id: string;
  readonly category_id: string;
  readonly linked_loan_id?: string | null;
  readonly notes?: string | null;
}

export interface UpdateRecurringPaymentRequest extends CreateRecurringPaymentRequest {
  readonly is_active: boolean;
}

export interface RecordRecurringPaymentRequest {
  readonly actual_amount: MoneyInput;
  readonly paid_date: string;
  readonly idempotency_key: string;
}

// ─── Parsers ─────────────────────────────────────────────────────────────────

export const parseListRecurringPaymentsResponse = responseParser(
  ListRecurringPaymentsResponseSchema,
  'ListRecurringPaymentsResponse',
);
export const parseRecurringPaymentResponse = responseParser(
  RecurringPaymentResponseSchema,
  'RecurringPaymentResponse',
);
export const parseRecurringPaymentRecordResponse = responseParser(
  RecurringPaymentRecordResponseSchema,
  'RecurringPaymentRecordResponse',
);
export const parseRecurringPaymentRecordPage = responseParser(
  RecurringPaymentRecordPageSchema,
  'RecurringPaymentRecordPage',
);
