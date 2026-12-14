import { knownWireValue } from '../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../core/i18n/models/messages-en';
import { DECIMAL_SCALE, decimalToScaledUnits } from '../../../shared/utils/decimal-format';
import {
  LOAN_STATUSES,
  type LoanKindResponse,
  type LoanPaymentResponse,
  type LoanResponse,
  PAYMENT_PURPOSES,
  SYSTEM_LOAN_KIND_CODES,
} from '../models/debt-dto';

const SYSTEM_CODES: ReadonlySet<string> = new Set(SYSTEM_LOAN_KIND_CODES);

/**
 * Display name of a loan kind: seeded system kinds are translated by code, family kinds keep the
 * name the family typed.
 */
export function loanKindLabel(
  kind: Pick<LoanKindResponse, 'is_system' | 'code' | 'name'>,
  translate: (key: TranslationKey) => string,
): string {
  return kind.is_system && SYSTEM_CODES.has(kind.code)
    ? translate(`debt.kind.${kind.code}` as TranslationKey)
    : kind.name;
}

/** Label of a loan status; a status this client does not know yet reads "Unknown" (rules §6). */
export function loanStatusLabelKey(status: LoanResponse['status']): TranslationKey {
  const known = knownWireValue(LOAN_STATUSES, status);
  return known ? `debt.status.${known}` : 'common.unknownValue';
}

/** Label of a payment purpose, with the same fallback. */
export function paymentPurposeLabelKey(purpose: LoanPaymentResponse['purpose']): TranslationKey {
  const known = knownWireValue(PAYMENT_PURPOSES, purpose);
  return known ? `loanDetail.purpose.${known}` : 'common.unknownValue';
}

/**
 * Whether the edit form can send the loan's status back: `PUT /loans/{id}` needs a status this client
 * knows, so a loan in a newer status is not offered for editing.
 */
export function hasKnownStatus(loan: Pick<LoanResponse, 'status'>): boolean {
  return knownWireValue(LOAN_STATUSES, loan.status) !== null;
}

/** Mirrors the backend `LoanName`, `LenderName` and `LoanKindName` limits (1..200 chars). */
export const LOAN_TEXT_MAX_LENGTH = 200;

const MONEY_PATTERN = /^\d+(?:\.\d{1,4})?$/;
/** `0 ..= 999.9999` with at most 4 decimals (the stored fraction keeps 6, `LN-02`). */
const RATE_PERCENT_PATTERN = /^\d{1,3}(?:\.\d{1,4})?$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidLoanText(raw: string): boolean {
  const len = raw.trim().length;
  return len > 0 && len <= LOAN_TEXT_MAX_LENGTH;
}

/** A `PositiveMoney` amount: an unsigned decimal string above zero, no float parsing (rules §4). */
export function isValidPositiveAmount(raw: string): boolean {
  const trimmed = raw.trim();
  return MONEY_PATTERN.test(trimmed) && /[1-9]/.test(trimmed);
}

export function isValidRatePercent(raw: string): boolean {
  return RATE_PERCENT_PATTERN.test(raw.trim());
}

/** Day of month of an ISO date (`YYYY-MM-DD`), or `null` when the string is not one. */
export function dayOfIsoDate(iso: string): number | null {
  const match = ISO_DATE_PATTERN.exec(iso.trim());
  return match ? Number(match[3]) : null;
}

/**
 * `LN-49`: the next payment date's day must equal `min(dueDay, last day of that month)`.
 * Unparsable input is left to the required-field checks and treated as consistent here.
 */
export function isDueDayConsistent(nextPaymentDate: string, dueDay: number): boolean {
  const match = ISO_DATE_PATTERN.exec(nextPaymentDate.trim());
  if (!match) {
    return true;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Number(match[3]) === Math.min(dueDay, lastDay);
}

/** Parses the due-day input: blank → `null` (the server derives it), else an integer `1..31`. */
export function parseDueDay(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (!/^\d{1,2}$/.test(trimmed)) {
    return 'invalid';
  }
  const day = Number(trimmed);
  return day >= 1 && day <= 31 ? day : 'invalid';
}

export interface CurrencyTotal {
  readonly currency: string;
  readonly amount: string;
}

/** Sums decimal strings per currency with `bigint` units; currencies are never mixed or converted. */
export function sumByCurrency(
  items: readonly { readonly amount: string; readonly currency: string }[],
): readonly CurrencyTotal[] {
  const totals = new Map<string, bigint>();
  for (const item of items) {
    totals.set(item.currency, (totals.get(item.currency) ?? 0n) + decimalToScaledUnits(item.amount));
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, units]) => ({ currency, amount: scaledUnitsToDecimal(units) }));
}

/** `DECIMAL_SCALE` units back to a decimal string with at least 2 decimals (`41230000n` → `"4123.00"`). */
export function scaledUnitsToDecimal(units: bigint): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const whole = abs / DECIMAL_SCALE;
  const fraction = (abs % DECIMAL_SCALE).toString().padStart(4, '0').replace(/0{1,2}$/, '');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/** A `NonNegativeMoney` amount: an unsigned decimal string, zero allowed. */
export function isValidNonNegativeAmount(raw: string): boolean {
  return MONEY_PATTERN.test(raw.trim());
}

/** `principal + interest == amount`, compared on `bigint` units (no floats, rules §4). */
export function isPaymentSplitBalanced(amount: string, principal: string, interest: string): boolean {
  return (
    decimalToScaledUnits(principal) + decimalToScaledUnits(interest) ===
    decimalToScaledUnits(amount)
  );
}

/** Sum or difference of two decimal strings, as a decimal string. */
export function addDecimals(a: string, b: string, sign: 1 | -1 = 1): string {
  const right = decimalToScaledUnits(b);
  return scaledUnitsToDecimal(decimalToScaledUnits(a) + (sign === 1 ? right : -right));
}

/** Whether `a > b` for two decimal strings. */
export function isDecimalGreater(a: string, b: string): boolean {
  return decimalToScaledUnits(a) > decimalToScaledUnits(b);
}

/** Account fields the payer rules need (a subset of the shared account lookup). */
export interface PayerAccountLike {
  readonly owner_member_id: string;
  readonly currency: string;
  readonly deleted_at: string | null;
}

/**
 * Ledger recording rights on an account (`LD-21`): `record_any_transaction`, or
 * `record_own_transactions` on an account the caller owns. Ignores deletion: reversing a payment is
 * authorized on its own account even if that account was soft-deleted since (api-design §2.5).
 */
export function hasRecordingRights(
  account: Pick<PayerAccountLike, 'owner_member_id'>,
  activeMemberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): boolean {
  return (
    canRecordAny ||
    (canRecordOwn && activeMemberId !== null && account.owner_member_id === activeMemberId)
  );
}

/** Whether a new payment may come from this account: recording rights on a live account. */
export function canRecordFromAccount(
  account: PayerAccountLike,
  activeMemberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): boolean {
  return (
    account.deleted_at === null &&
    hasRecordingRights(account, activeMemberId, canRecordAny, canRecordOwn)
  );
}

/**
 * Payer picker (UI-2, mock M13): accounts the caller may record from, those in the loan currency
 * first; an account in another currency pays with a `source_amount` (`LN-55`).
 */
export function payerAccountsFor<T extends PayerAccountLike>(
  accounts: readonly T[],
  loanCurrency: string,
  activeMemberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): readonly T[] {
  const allowed = accounts.filter((account) =>
    canRecordFromAccount(account, activeMemberId, canRecordAny, canRecordOwn),
  );
  return [
    ...allowed.filter((account) => account.currency === loanCurrency),
    ...allowed.filter((account) => account.currency !== loanCurrency),
  ];
}

// ─── Cross-currency payments (`LN-55`, mock M13) ────────────────────────────

const FIXED_PATTERN = /^(\d+)(?:\.(\d+))?$/;

/** Unsigned decimal string → integer units with `dp` decimals (extra digits dropped). */
function toFixedUnits(raw: string, dp: number): bigint {
  const match = FIXED_PATTERN.exec(raw.trim());
  if (!match) {
    return 0n;
  }
  return BigInt(match[1] + (match[2] ?? '').slice(0, dp).padEnd(dp, '0'));
}

function divHalfEven(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const twice = (numerator % denominator) * 2n;
  return twice > denominator || (twice === denominator && quotient % 2n === 1n)
    ? quotient + 1n
    : quotient;
}

function fixedToString(units: bigint, dp: number): string {
  const scale = 10n ** BigInt(dp);
  return `${units / scale}.${(units % scale).toString().padStart(dp, '0')}`;
}

/** `amount × rate`, rounded half-even to 2 decimals (`250.00` × `19.50000000` → `4875.00`). */
export function convertAtRate(amount: string, rate: string): string {
  return fixedToString(divHalfEven(toFixedUnits(amount, 2) * toFixedUnits(rate, 8), 10n ** 8n), 2);
}

/** Rate implied by two amounts, `source / amount`, half-even to 4 decimals; `null` for a zero amount. */
export function impliedRate(source: string, amount: string): string | null {
  const divisor = toFixedUnits(amount, 4);
  return divisor === 0n
    ? null
    : fixedToString(divHalfEven(toFixedUnits(source, 4) * 10n ** 4n, divisor), 4);
}

/** An 8-decimal wire rate for display: trailing zeros dropped, at least 4 decimals (`19.50000000` → `19.5000`). */
export function formatRate(rate: string): string {
  const [whole, fraction = ''] = rate.trim().split('.');
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(4, '0')}`;
}

// ─── Credit-card linking (ADR-0014 revision, `LN-22..27`) ───────────────────

/** Only the system `credit_card` kind can be linked to a card (`LN-22`). */
export function isLinkableKind(kind: Pick<LoanKindResponse, 'is_system' | 'code'> | undefined): boolean {
  return kind !== undefined && kind.is_system && kind.code === 'credit_card';
}

/** Account fields the link picker needs (a subset of the shared account lookup). */
export interface LinkableAccountLike {
  readonly id: string;
  readonly kind: string;
  readonly currency: string;
  readonly deleted_at: string | null;
}

/**
 * Cards a loan in `currency` may link to: active `credit_card` accounts in that currency that no other
 * non-deleted loan uses (`LN-22`). The server re-checks under a row lock (`409 ACCOUNT_ALREADY_LINKED`).
 */
export function linkableCards<T extends LinkableAccountLike>(
  accounts: readonly T[],
  loans: readonly Pick<LoanResponse, 'id' | 'linked_account_id' | 'deleted_at'>[],
  currency: string,
  forLoanId: string | null = null,
): readonly T[] {
  const taken = new Set(
    loans
      .filter((loan) => loan.deleted_at === null && loan.id !== forLoanId)
      .map((loan) => loan.linked_account_id)
      .filter((id): id is string => id !== null),
  );
  return accounts.filter(
    (account) =>
      account.kind === 'credit_card' &&
      account.deleted_at === null &&
      account.currency === currency &&
      !taken.has(account.id),
  );
}

/** "Visa Gold ·4410", or the name alone without a card number. */
export function accountShortLabel(account: { readonly name: string; readonly last_four: string | null }): string {
  return account.last_four ? `${account.name} ·${account.last_four}` : account.name;
}

/** `YYYY-MM-DD` of a UTC date. */
export function isoDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * `LN-50`: `paid_date` must lie between `max(opened_date, latest non-reversed paid_date)` and
 * tomorrow (UTC). `latestPaidDate` is `null` when no payment counts yet.
 */
export function paymentDateWindow(
  openedDate: string,
  latestPaidDate: string | null,
  now: Date,
): { readonly min: string; readonly max: string } {
  const tomorrow = new Date(now.getTime());
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const min = latestPaidDate && latestPaidDate > openedDate ? latestPaidDate : openedDate;
  return { min, max: isoDateUtc(tomorrow) };
}

/** Mirrors the backend `add_one_month_anchored`, shifted by `months` (`+1` after an installment). */
export function shiftAnchoredMonth(iso: string, dueDay: number, months: 1 | -1): string {
  const match = ISO_DATE_PATTERN.exec(iso.trim());
  if (!match) {
    return iso;
  }
  const monthIndex = Number(match[1]) * 12 + (Number(match[2]) - 1) + months;
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(dueDay, lastDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The active loan due soonest, or `null`. ISO dates compare correctly as strings. */
export function nextDueLoan(loans: readonly LoanResponse[]): LoanResponse | null {
  let next: LoanResponse | null = null;
  for (const loan of loans) {
    if (loan.status !== 'active' || loan.deleted_at !== null) {
      continue;
    }
    if (!next || loan.next_payment_date < next.next_payment_date) {
      next = loan;
    }
  }
  return next;
}
