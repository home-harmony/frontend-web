import { knownWireValue } from '../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../core/i18n/models/messages-en';
import { decimalToScaledUnits, parseDecimalSign } from '../../../shared/utils/decimal-format';
import {
  BUDGET_STATUSES,
  type BudgetEnvelopeResponse,
  type BudgetResponse,
  ENVELOPE_KINDS,
} from '../models/budget-dto';

export const DEFAULT_ALERT_THRESHOLD = 80;
export const MIN_ALERT_THRESHOLD = 1;
export const MAX_ALERT_THRESHOLD = 100;

const NON_NEGATIVE_MONEY_PATTERN = /^\d+(?:\.\d{1,4})?$/;

export interface BudgetYearMonth {
  readonly year: number;
  readonly month: number;
}

/** Current UTC calendar year and 1-based month (`1..=12`). */
export function currentUtcYearMonth(): BudgetYearMonth {
  const now = new Date();
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

/** Shifts `{ year, month }` by `deltaMonths` across year boundaries cleanly. */
export function shiftYearMonth(ym: BudgetYearMonth, deltaMonths: number): BudgetYearMonth {
  const zeroBased = ym.year * 12 + (ym.month - 1) + deltaMonths;
  const year = Math.floor(zeroBased / 12);
  const month = ((zeroBased % 12) + 12) % 12 + 1;
  return { year, month };
}

/** Formats `{ year, month }` as `YYYY-MM`. */
export function formatYearMonth(ym: BudgetYearMonth): string {
  return `${ym.year}-${String(ym.month).padStart(2, '0')}`;
}

/** Validates an unsigned non-negative decimal string (`>= 0`, at most 4 decimal places). */
export function isValidNonNegativeDecimal(raw: string): boolean {
  return NON_NEGATIVE_MONEY_PATTERN.test(raw.trim());
}

/** Parses an integer alert threshold percentage in `1..=100`, or `null` if invalid. */
export function parseAlertThreshold(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,3}$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return value >= MIN_ALERT_THRESHOLD && value <= MAX_ALERT_THRESHOLD ? value : null;
}

/** Exact integer percentage (`0..=100`) using `bigint` fixed-point units (zero float math). */
export function spentPercentCapped(spent: string, limit: string): number {
  const spentUnits = decimalToScaledUnits(spent);
  const limitUnits = decimalToScaledUnits(limit);
  if (spentUnits <= 0n) {
    return 0;
  }
  if (limitUnits <= 0n) {
    return 100;
  }
  const pct = Number((spentUnits * 100n) / limitUnits);
  return Math.min(100, Math.max(0, pct));
}

/** Returns true when `remaining` is strictly negative (over budget). */
export function isOverBudget(remaining: string): boolean {
  return parseDecimalSign(remaining) === 'negative';
}

/** Localized label key for `BudgetStatus`, with unknown-value fallback (ADR-0025). */
export function budgetStatusLabelKey(status: BudgetResponse['status']): TranslationKey {
  const known = knownWireValue(BUDGET_STATUSES, status);
  return known ? `budget.status.${known}` : 'common.unknownValue';
}

/** Localized label key for `EnvelopeKind`, with unknown-value fallback (ADR-0025). */
export function envelopeKindLabelKey(kind: BudgetEnvelopeResponse['kind']): TranslationKey {
  const known = knownWireValue(ENVELOPE_KINDS, kind);
  return known ? `budget.kind.${known}` : 'common.unknownValue';
}

/** Returns envelopes sorted ascending by `order_index`. */
export function sortEnvelopes(
  envelopes: readonly BudgetEnvelopeResponse[],
): readonly BudgetEnvelopeResponse[] {
  return [...envelopes].sort((a, b) => a.order_index - b.order_index);
}

/** Unique sorted list of all missing FX currency pairs across spent and TDS calculations. */
export function budgetMissingFxPairs(budget: BudgetResponse): readonly string[] {
  return [...new Set([...budget.missing_pairs, ...budget.surplus_missing_pairs])].sort((a, b) =>
    a.localeCompare(b),
  );
}
