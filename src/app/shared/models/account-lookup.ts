import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../core/http/utils/response-schema';
import { ACCOUNT_KINDS } from './financial';

/**
 * The fields of `GET /accounts` (`ListAccountsResponse`, api-design.md §2.3) that other features
 * read to name, pick or check an account. Zod schema per ADR-0025 rule 17: other keys are
 * stripped, an account kind this client does not know yet parses as `UnknownWireValue`.
 */
export const AccountLookupItemSchema = z.object({
  id: z.string(),
  owner_member_id: z.string(),
  name: z.string(),
  kind: extensibleEnum(ACCOUNT_KINDS),
  currency: z.string(),
  last_four: z.nullable(z.string()),
  color: z.nullable(z.string()),
  deleted_at: z.nullable(z.string()),
});
export type AccountLookupItem = WireType<typeof AccountLookupItemSchema>;

export const ListAccountLookupResponseSchema = z.object({
  items: z.array(AccountLookupItemSchema),
});
export type ListAccountLookupResponse = WireType<typeof ListAccountLookupResponseSchema>;

/** `parse` for `httpResource` over `AccountsLookup.listRequest()`. */
export const parseListAccountLookupResponse = responseParser(
  ListAccountLookupResponseSchema,
  'ListAccountLookupResponse',
);
