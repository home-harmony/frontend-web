import * as z from 'zod/mini';

/** Zod schema of `CursorPageResponse<T>` for one item schema (ADR-0025 rule 17). */
export function cursorPageSchema<T extends z.ZodMiniType>(item: T) {
  return z.object({
    items: z.array(item),
    next_cursor: z.nullable(z.string()),
    has_more: z.boolean(),
  });
}
