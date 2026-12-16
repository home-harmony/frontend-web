import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../core/http/utils/response-schema';
import { CATEGORY_KINDS } from './financial';

/**
 * The fields of `GET /categories` (`CategoryResponse`, api-design.md §2.4.1) that sibling contexts
 * (`recurring`, `budget`) read to label or pick a category without importing `features/ledger/`.
 */
export const CategoryLookupItemSchema = z.object({
  id: z.string(),
  family_id: z.nullable(z.string()),
  is_system: z.boolean(),
  name: z.string(),
  kind: extensibleEnum(CATEGORY_KINDS),
  icon: z.nullable(z.string()),
  color: z.nullable(z.string()),
  deleted_at: z.nullable(z.string()),
});
export type CategoryLookupItem = WireType<typeof CategoryLookupItemSchema>;

export const ListCategoryLookupResponseSchema = z.object({
  items: z.array(CategoryLookupItemSchema),
});
export type ListCategoryLookupResponse = WireType<typeof ListCategoryLookupResponseSchema>;

/** `parse` for `httpResource` over `CategoriesLookup.listRequest()`. */
export const parseListCategoryLookupResponse = responseParser(
  ListCategoryLookupResponseSchema,
  'ListCategoryLookupResponse',
);
