import { knownWireValue } from '../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../core/i18n/models/messages-en';
import type { AccountLookupItem } from '../../../shared/models/account-lookup';
import type { CategoryLookupItem } from '../../../shared/models/category-lookup';
import type { LoanLookupItem } from '../../../shared/models/loan-lookup';
import {
  type FrequencyConfigInput,
  PAYMENT_FREQUENCIES,
  type PaymentFrequency,
  RECURRING_KINDS,
  RECURRING_LEDGER_STATUSES,
  type RecurringPaymentRecordResponse,
  type RecurringPaymentResponse,
} from '../models/recurring-dto';

export const RECURRING_NAME_MAX = 200;
export const RECURRING_NOTES_MAX = 1000;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MONEY_PATTERN = /^\d+(?:\.\d{1,4})?$/;

export type RecurringRecordBadge = 'pending' | 'ledgerized' | 'failed' | 'reversed' | 'unknown';

/** Validates a positive unsigned decimal string without float parsing (`RC-03`). */
export function isValidPositiveDecimal(raw: string): boolean {
  const trimmed = raw.trim();
  return MONEY_PATTERN.test(trimmed) && /[1-9]/.test(trimmed);
}

/** Localized label key for `RecurringKind`, with unknown-value fallback (ADR-0025). */
export function recurringKindLabelKey(kind: RecurringPaymentResponse['kind']): TranslationKey {
  const known = knownWireValue(RECURRING_KINDS, kind);
  return known ? `recurring.kind.${known}` : 'common.unknownValue';
}

/** Localized label key for `PaymentFrequency`, with unknown-value fallback (ADR-0025). */
export function paymentFrequencyLabelKey(
  frequency: RecurringPaymentResponse['frequency'],
): TranslationKey {
  const known = knownWireValue(PAYMENT_FREQUENCIES, frequency);
  return known ? `recurring.frequency.${known}` : 'common.unknownValue';
}

/** Edit form requires known `kind` and `frequency` values so `PUT` never sends corrupted enums. */
export function hasKnownRecurringEnums(
  item: Pick<RecurringPaymentResponse, 'kind' | 'frequency'>,
): boolean {
  return (
    knownWireValue(RECURRING_KINDS, item.kind) !== null &&
    knownWireValue(PAYMENT_FREQUENCIES, item.frequency) !== null
  );
}

/** Parses a `1..=28` integer day input, returning `null` if outside range or non-numeric. */
export function parseRecurringDueDay(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) {
    return null;
  }
  const day = Number(trimmed);
  return day >= 1 && day <= 28 ? day : null;
}

/** Parses a `1..=12` integer anchor month input, returning `null` if invalid. */
export function parseAnchorMonth(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) {
    return null;
  }
  const month = Number(trimmed);
  return month >= 1 && month <= 12 ? month : null;
}

/** Builds wire `FrequencyConfigInput` matching `RC-06`, omitting `anchor_month` for monthly. */
export function buildFrequencyConfig(
  frequency: PaymentFrequency,
  dueDayMode: 'day' | 'last',
  dueDayRaw: string,
  anchorMonthRaw: string,
): FrequencyConfigInput | null {
  if (frequency === 'irregular') {
    return null;
  }
  const dueDay = dueDayMode === 'last' ? 'last' : parseRecurringDueDay(dueDayRaw);
  if (dueDay === null) {
    return null;
  }
  if (frequency === 'monthly') {
    return { due_day: dueDay };
  }
  const anchorMonth = parseAnchorMonth(anchorMonthRaw);
  return anchorMonth === null ? null : { due_day: dueDay, anchor_month: anchorMonth };
}

/** Mirrors `LD-12`: caller may record on any account with grant, or own accounts otherwise. */
export function canRecordOnAccount(
  account: Pick<AccountLookupItem, 'owner_member_id' | 'deleted_at'> | undefined,
  memberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): boolean {
  if (!account || account.deleted_at !== null) {
    return false;
  }
  return canReverseOnAccount(account, memberId, canRecordAny, canRecordOwn);
}

/** Reversing a record is allowed even after its payment account is soft-deleted (`RC-28`). */
export function canReverseOnAccount(
  account: Pick<AccountLookupItem, 'owner_member_id'> | undefined,
  memberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): boolean {
  if (!account) {
    return false;
  }
  return canRecordAny || (canRecordOwn && memberId !== null && account.owner_member_id === memberId);
}

/**
 * Active accounts matching `currency`, plus `currentAccountId` on edit so an unchanged deleted
 * account remains selectable (`RC-12`).
 */
export function eligibleAccountsForRecurring(
  accounts: readonly AccountLookupItem[],
  currency: string,
  currentAccountId?: string | null,
): readonly AccountLookupItem[] {
  return accounts.filter(
    (account) =>
      account.currency === currency &&
      (account.deleted_at === null || (currentAccountId != null && account.id === currentAccountId)),
  );
}

/**
 * Active expense categories, plus `currentCategoryId` on edit so an unchanged deleted category
 * remains selectable (`RC-12`).
 */
export function eligibleExpenseCategories(
  categories: readonly CategoryLookupItem[],
  currentCategoryId?: string | null,
): readonly CategoryLookupItem[] {
  return categories.filter(
    (category) =>
      category.kind === 'expense' &&
      (category.deleted_at === null ||
        (currentCategoryId != null && category.id === currentCategoryId)),
  );
}

/**
 * Non-deleted loans in `currency` with status !== `'paid_off'` (`RC-18`, `RC-19`), plus
 * `currentLinkedLoanId` on edit so an unchanged paid-off link remains visible (`RC-20`).
 */
export function eligibleLoansForInsurance(
  loans: readonly LoanLookupItem[],
  currency: string,
  currentLinkedLoanId?: string | null,
): readonly LoanLookupItem[] {
  return loans.filter((loan) => {
    if (loan.current_balance.currency !== currency) {
      return false;
    }
    if (currentLinkedLoanId != null && loan.id === currentLinkedLoanId) {
      return true;
    }
    return loan.deleted_at === null && loan.status !== 'paid_off';
  });
}

/** Ledger badge state for a recurring record; failed sync stays visible as `'failed'`. */
export function recordBadgeFor(record: RecurringPaymentRecordResponse): RecurringRecordBadge {
  const status = knownWireValue(RECURRING_LEDGER_STATUSES, record.ledger_status) ?? 'unknown';
  return record.reversed_at !== null && status !== 'failed' ? 'reversed' : status;
}

/** Today's UTC calendar date (`YYYY-MM-DD`). */
export function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Generates a v4 UUID idempotency key for dialog submissions (`RC-27`). */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = (): string => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}
