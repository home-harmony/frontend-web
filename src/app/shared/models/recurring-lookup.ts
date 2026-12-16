import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../core/http/utils/response-schema';
import { MoneySchema } from './financial-schema';

export const RECURRING_LOOKUP_FREQUENCIES = ['monthly', 'quarterly', 'annual', 'irregular'] as const;
export type RecurringLookupFrequency = (typeof RECURRING_LOOKUP_FREQUENCIES)[number];

/**
 * The fields of `GET /recurring?linked_loan_id=` (`RecurringPaymentResponse`, api-design.md §2.6)
 * that `debt-planner` (`LoanDetail`) reads without importing `features/recurring/`.
 */
export const RecurringLookupItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  amount: MoneySchema,
  monthly_share: MoneySchema,
  frequency: extensibleEnum(RECURRING_LOOKUP_FREQUENCIES),
  next_due_date: z.nullable(z.string()),
  is_active: z.boolean(),
  linked_loan_id: z.nullable(z.string()),
});
export type RecurringLookupItem = WireType<typeof RecurringLookupItemSchema>;

export const ListRecurringLookupResponseSchema = z.object({
  items: z.array(RecurringLookupItemSchema),
});
export type ListRecurringLookupResponse = WireType<typeof ListRecurringLookupResponseSchema>;

/** `parse` for `httpResource` over `RecurringLookup.listForLoanRequest()`. */
export const parseListRecurringLookupResponse = responseParser(
  ListRecurringLookupResponseSchema,
  'ListRecurringLookupResponse',
);
