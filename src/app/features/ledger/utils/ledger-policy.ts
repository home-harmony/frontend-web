import { ApiHttpError } from '../../../core/http/models/api-http-error';
import type { AccountLookupItem } from '../../../shared/models/account-lookup';
import type { CategoryKind } from '../../../shared/models/financial';
import type {
  CreatableTransactionKind,
  StaleTransactionReason,
  TransactionResponse,
} from '../models/ledger-dto';

const POSITIVE_DECIMAL_PATTERN = /^\d+(?:\.\d{1,4})?$/;
const NON_ZERO_DIGIT_PATTERN = /[1-9]/;
const UTC_DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

export function generateIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isPositiveDecimalString(raw: string): boolean {
  const trimmed = raw.trim();
  return POSITIVE_DECIMAL_PATTERN.test(trimmed) && NON_ZERO_DIGIT_PATTERN.test(trimmed);
}

export function parseTagsInput(raw: string): readonly string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      tags.push(trimmed);
    }
  }
  return tags;
}

export function targetCategoryKindForTx(kind: CreatableTransactionKind): CategoryKind {
  switch (kind) {
    case 'expense':
      return 'expense';
    case 'income':
      return 'income';
    case 'transfer':
    case 'cash_withdrawal':
      return 'transfer';
  }
}

export function filterAccountsForTxLeg(
  accounts: readonly AccountLookupItem[],
  kind: CreatableTransactionKind,
  leg: 'source' | 'destination',
  activeMemberId: string | null,
  canRecordAny: boolean,
): readonly AccountLookupItem[] {
  return accounts.filter((acc) => {
    if (acc.deleted_at !== null) {
      return false;
    }
    if (!canRecordAny && (!activeMemberId || acc.owner_member_id !== activeMemberId)) {
      return false;
    }
    if (kind === 'cash_withdrawal') {
      return leg === 'source' ? acc.kind !== 'cash' : acc.kind === 'cash';
    }
    return true;
  });
}

export function isCrossCurrencyTransfer(
  kind: CreatableTransactionKind,
  sourceAccount: AccountLookupItem | null,
  destinationAccount: AccountLookupItem | null,
): boolean {
  if (kind !== 'transfer' && kind !== 'cash_withdrawal') {
    return false;
  }
  if (!sourceAccount || !destinationAccount) {
    return false;
  }
  return sourceAccount.currency !== destinationAccount.currency;
}

export function collectSupersededTransactionIds(
  transactions: readonly TransactionResponse[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const tx of transactions) {
    if (tx.amendment_of_id) {
      ids.add(tx.amendment_of_id);
    }
  }
  return ids;
}

/** Maps a failed amend/delete to a stale-feed reason, or `null` when the error is a real failure. */
export function staleReasonFor(err: unknown): StaleTransactionReason | null {
  if (!(err instanceof ApiHttpError)) {
    return null;
  }
  if (err.code === 'TRANSACTION_DELETED') {
    return 'deleted';
  }
  return err.code === 'TRANSACTION_ALREADY_AMENDED' ? 'amended' : null;
}

export function canMutateTransaction(
  tx: TransactionResponse,
  activeMemberId: string | null,
  canRecordOwn: boolean,
  canRecordAny: boolean,
  supersededIds: ReadonlySet<string>,
  accountOwnerById: ReadonlyMap<string, string>,
): boolean {
  if (
    tx.kind === 'reversal' ||
    tx.kind === 'loan_payment' ||
    tx.deleted_at !== null ||
    supersededIds.has(tx.id)
  ) {
    return false;
  }
  if (canRecordAny) {
    return true;
  }
  if (!canRecordOwn || activeMemberId === null || tx.recorded_by !== activeMemberId) {
    return false;
  }
  const touched = [tx.source_account_id, tx.destination_account_id].filter(
    (id): id is string => id !== null,
  );
  return touched.every((accountId) => accountOwnerById.get(accountId) === activeMemberId);
}

export function toUtcStartOfDay(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  return UTC_DATE_ONLY_PATTERN.test(trimmed) ? `${trimmed}T00:00:00Z` : null;
}

export function toUtcEndOfDay(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  return UTC_DATE_ONLY_PATTERN.test(trimmed) ? `${trimmed}T23:59:59.999999Z` : null;
}

export function toUtcDateTimeInputValue(isoTimestamp: string): string {
  const trimmed = isoTimestamp.trim();
  return trimmed.length >= 19 ? trimmed.slice(0, 19) : trimmed;
}

/** Returns `null` for an empty or unparseable input so callers can surface a validation error. */
export function fromDateTimeInputToUtcIso(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return null;
  }
  if (LOCAL_DATETIME_PATTERN.test(trimmed)) {
    const iso = trimmed.length === 16 ? `${trimmed}:00Z` : `${trimmed}Z`;
    return Number.isNaN(new Date(iso).getTime()) ? null : iso;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
