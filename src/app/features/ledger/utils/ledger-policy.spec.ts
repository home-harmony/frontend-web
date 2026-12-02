import { ApiHttpError } from '../../../core/http/models/api-http-error';
import type { AccountLookupItem } from '../../../shared/models/account-lookup';
import type { TransactionResponse } from '../models/ledger-dto';
import {
  canMutateTransaction,
  collectSupersededTransactionIds,
  filterAccountsForTxLeg,
  fromDateTimeInputToUtcIso,
  generateIdempotencyKey,
  isCrossCurrencyTransfer,
  isPositiveDecimalString,
  parseTagsInput,
  staleReasonFor,
  targetCategoryKindForTx,
  toUtcDateTimeInputValue,
  toUtcEndOfDay,
  toUtcStartOfDay,
} from './ledger-policy';

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: 'acc-mdl',
    owner_member_id: 'm-owner',
    name: 'MAIB Debit',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '4821',
    color: '#2F6F4E',
    deleted_at: null,
  },
  {
    id: 'acc-eur',
    owner_member_id: 'm-owner',
    name: 'EUR Bank',
    kind: 'bank_account',
    currency: 'EUR',
    last_four: null,
    color: '#2A628F',
    deleted_at: null,
  },
  {
    id: 'acc-cash',
    owner_member_id: 'm-child',
    name: 'Child Cash',
    kind: 'cash',
    currency: 'MDL',
    last_four: null,
    color: '#8D6E2F',
    deleted_at: null,
  },
  {
    id: 'acc-deleted',
    owner_member_id: 'm-owner',
    name: 'Old Card',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '0000',
    color: null,
    deleted_at: '2026-11-01T00:00:00Z',
  },
];

function makeTx(overrides: Partial<TransactionResponse> = {}): TransactionResponse {
  return {
    id: 'tx-1',
    family_id: 'fam-1',
    recorded_by: 'm-owner',
    kind: 'expense',
    amount: { amount: '120.00', currency: 'MDL' },
    destination_amount: null,
    source_account_id: 'acc-mdl',
    destination_account_id: null,
    category_id: 'cat-1',
    amendment_of_id: null,
    tags: [],
    description: 'Groceries',
    implied_rate: null,
    fx_spread: null,
    occurred_at: '2026-12-01T10:00:00Z',
    created_at: '2026-12-01T10:00:00Z',
    idempotency_key: '11111111-1111-4111-8111-111111111111',
    deleted_at: null,
    ...overrides,
  };
}

describe('ledger-policy', () => {
  it('validates strictly positive decimal strings and parses deduplicated tags', () => {
    expect(isPositiveDecimalString('100')).toBe(true);
    expect(isPositiveDecimalString('0.0001')).toBe(true);
    expect(isPositiveDecimalString('0')).toBe(false);
    expect(isPositiveDecimalString('0.00')).toBe(false);
    expect(isPositiveDecimalString('-12.50')).toBe(false);
    expect(isPositiveDecimalString('12.12345')).toBe(false);

    expect(parseTagsInput(' food, travel, food , , fx ')).toEqual(['food', 'travel', 'fx']);
    expect(targetCategoryKindForTx('cash_withdrawal')).toBe('transfer');
    expect(generateIdempotencyKey()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('filters accounts for CashWithdrawal (Non-Cash -> Cash) and scopes own accounts', () => {
    const srcForOwner = filterAccountsForTxLeg(ACCOUNTS, 'cash_withdrawal', 'source', 'm-owner', true);
    expect(srcForOwner.map((a) => a.id)).toEqual(['acc-mdl', 'acc-eur']);

    const dstForOwner = filterAccountsForTxLeg(
      ACCOUNTS,
      'cash_withdrawal',
      'destination',
      'm-owner',
      true,
    );
    expect(dstForOwner.map((a) => a.id)).toEqual(['acc-cash']);

    const childOnly = filterAccountsForTxLeg(ACCOUNTS, 'expense', 'source', 'm-child', false);
    expect(childOnly.map((a) => a.id)).toEqual(['acc-cash']);
  });

  it('detects cross-currency transfers and locks reversal/superseded mutations', () => {
    expect(isCrossCurrencyTransfer('transfer', ACCOUNTS[1], ACCOUNTS[0])).toBe(true);
    expect(isCrossCurrencyTransfer('transfer', ACCOUNTS[0], ACCOUNTS[2])).toBe(false);
    expect(isCrossCurrencyTransfer('expense', ACCOUNTS[1], ACCOUNTS[0])).toBe(false);

    const orig = makeTx({ id: 'tx-orig', recorded_by: 'm-child', source_account_id: 'acc-cash' });
    const rev = makeTx({
      id: 'tx-rev',
      kind: 'reversal',
      amendment_of_id: 'tx-orig',
      source_account_id: 'acc-cash',
    });
    const corr = makeTx({ id: 'tx-corr', amendment_of_id: 'tx-orig', recorded_by: 'm-child', source_account_id: 'acc-cash' });
    const childOnOwnerAcc = makeTx({
      id: 'tx-child-owner-acc',
      recorded_by: 'm-child',
      source_account_id: 'acc-mdl',
    });
    const ownerMap = new Map(ACCOUNTS.map((a) => [a.id, a.owner_member_id] as const));

    const superseded = collectSupersededTransactionIds([orig, rev, corr]);
    expect(superseded.has('tx-orig')).toBe(true);

    expect(canMutateTransaction(orig, 'm-owner', true, true, superseded, ownerMap)).toBe(false);
    expect(canMutateTransaction(rev, 'm-owner', true, true, superseded, ownerMap)).toBe(false);
    expect(canMutateTransaction(corr, 'm-child', true, false, superseded, ownerMap)).toBe(true);
    expect(canMutateTransaction(childOnOwnerAcc, 'm-child', true, false, superseded, ownerMap)).toBe(false);
    expect(canMutateTransaction(corr, 'm-other-child', true, false, superseded, ownerMap)).toBe(false);
  });

  it('formats date boundaries and UTC timestamps', () => {
    expect(toUtcStartOfDay('2026-11-01')).toBe('2026-11-01T00:00:00Z');
    expect(toUtcEndOfDay('2026-11-30')).toBe('2026-11-30T23:59:59.999999Z');
    expect(fromDateTimeInputToUtcIso('2026-12-02T11:40')).toBe('2026-12-02T11:40:00Z');
    expect(fromDateTimeInputToUtcIso('2026-12-02T11:40:45')).toBe('2026-12-02T11:40:45Z');
    expect(toUtcDateTimeInputValue('2026-12-02T11:40:45.123456Z')).toBe('2026-12-02T11:40:45');
  });

  it('maps only stale-target error codes to a stale reason', () => {
    const apiError = (code: string): ApiHttpError =>
      new ApiHttpError({ status: 409, code, localizedMessage: code, problem: null, cause: null });
    expect(staleReasonFor(apiError('TRANSACTION_DELETED'))).toBe('deleted');
    expect(staleReasonFor(apiError('TRANSACTION_ALREADY_AMENDED'))).toBe('amended');
    expect(staleReasonFor(apiError('INSUFFICIENT_ROLE'))).toBeNull();
    expect(staleReasonFor(new Error('network'))).toBeNull();
  });

  it('rejects empty or unparseable date inputs instead of falling back to "now"', () => {
    expect(fromDateTimeInputToUtcIso('')).toBeNull();
    expect(fromDateTimeInputToUtcIso('   ')).toBeNull();
    expect(fromDateTimeInputToUtcIso('garbage')).toBeNull();
    expect(fromDateTimeInputToUtcIso('2026-13-45T25:99')).toBeNull();
  });
});
