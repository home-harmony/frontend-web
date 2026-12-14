import * as z from 'zod/mini';

/**
 * Zod schemas for the money and paging wire shapes in `financial.ts` (ADR-0025 rule 17).
 *
 * Amounts stay decimal strings (rules §4): the schema checks the shape, the server owns the sign
 * rules of `SignedMoney`, `PositiveMoney` and `NonNegativeMoney`.
 */
export const MoneySchema = z.object({
  amount: z.string(),
  currency: z.string(),
});
