import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../core/http/utils/response-schema';
import { MoneySchema } from './financial-schema';

export const LOAN_LOOKUP_STATUSES = ['active', 'paused', 'paid_off'] as const;
export type LoanLookupStatus = (typeof LOAN_LOOKUP_STATUSES)[number];

/**
 * The fields of `GET /loans` (`LoanResponse`, api-design.md §2.5.1) that sibling contexts
 * (`recurring`) read to pick a loan for linked insurance without importing `features/debt-planner/`.
 */
export const LoanLookupItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  lender: z.nullable(z.string()),
  loan_kind_name: z.string(),
  current_balance: MoneySchema,
  status: extensibleEnum(LOAN_LOOKUP_STATUSES),
  deleted_at: z.nullable(z.string()),
});
export type LoanLookupItem = WireType<typeof LoanLookupItemSchema>;

export const ListLoanLookupResponseSchema = z.object({
  items: z.array(LoanLookupItemSchema),
});
export type ListLoanLookupResponse = WireType<typeof ListLoanLookupResponseSchema>;

/** `parse` for `httpResource` over `LoansLookup.listRequest()`. */
export const parseListLoanLookupResponse = responseParser(
  ListLoanLookupResponseSchema,
  'ListLoanLookupResponse',
);
