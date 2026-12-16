import type { UnknownWireValue } from '../../../core/http/utils/response-schema';
import type { AccountLookupItem } from '../../../shared/models/account-lookup';
import type { CategoryLookupItem } from '../../../shared/models/category-lookup';
import type { LoanLookupItem } from '../../../shared/models/loan-lookup';
import type { RecurringPaymentRecordResponse, RecurringPaymentResponse } from '../models/recurring-dto';
import {
  buildFrequencyConfig,
  canRecordOnAccount,
  canReverseOnAccount,
  eligibleAccountsForRecurring,
  eligibleExpenseCategories,
  eligibleLoansForInsurance,
  hasKnownRecurringEnums,
  isValidPositiveDecimal,
  paymentFrequencyLabelKey,
  recordBadgeFor,
  recurringKindLabelKey,
} from './recurring-policy';

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: 'acc-1',
    owner_member_id: 'm-1',
    name: 'MAIB Card',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '4821',
    color: null,
    deleted_at: null,
  },
  {
    id: 'acc-2',
    owner_member_id: 'm-2',
    name: 'Deleted MDL Card',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '0001',
    color: null,
    deleted_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc-3',
    owner_member_id: 'm-1',
    name: 'EUR Account',
    kind: 'bank_account',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: null,
  },
];

const CATEGORIES: readonly CategoryLookupItem[] = [
  {
    id: 'cat-exp',
    family_id: null,
    is_system: true,
    name: 'Utilities',
    kind: 'expense',
    icon: null,
    color: null,
    deleted_at: null,
  },
  {
    id: 'cat-del',
    family_id: 'fam-1',
    is_system: false,
    name: 'Old Utility',
    kind: 'expense',
    icon: null,
    color: null,
    deleted_at: '2026-12-02T00:00:00Z',
  },
  {
    id: 'cat-inc',
    family_id: null,
    is_system: true,
    name: 'Salary',
    kind: 'income',
    icon: null,
    color: null,
    deleted_at: null,
  },
];

const LOANS: readonly LoanLookupItem[] = [
  {
    id: 'loan-active-mdl',
    name: 'Mortgage',
    lender: 'MAIB',
    loan_kind_name: 'Mortgage',
    current_balance: { amount: '100000.00', currency: 'MDL' },
    status: 'active',
    deleted_at: null,
  },
  {
    id: 'loan-paused-mdl',
    name: 'Paused Loan',
    lender: null,
    loan_kind_name: 'Personal',
    current_balance: { amount: '5000.00', currency: 'MDL' },
    status: 'paused',
    deleted_at: null,
  },
  {
    id: 'loan-paid-mdl',
    name: 'Paid Off Loan',
    lender: null,
    loan_kind_name: 'Auto',
    current_balance: { amount: '0.00', currency: 'MDL' },
    status: 'paid_off',
    deleted_at: null,
  },
  {
    id: 'loan-eur',
    name: 'Euro Loan',
    lender: null,
    loan_kind_name: 'Mortgage',
    current_balance: { amount: '40000.00', currency: 'EUR' },
    status: 'active',
    deleted_at: null,
  },
];

describe('recurring-policy', () => {
  it('validates positive decimal strings without float coercion', () => {
    expect(isValidPositiveDecimal('450.00')).toBe(true);
    expect(isValidPositiveDecimal('0.01')).toBe(true);
    expect(isValidPositiveDecimal('999999999999.99')).toBe(true);
    expect(isValidPositiveDecimal('0')).toBe(false);
    expect(isValidPositiveDecimal('0.00')).toBe(false);
    expect(isValidPositiveDecimal('-10.00')).toBe(false);
    expect(isValidPositiveDecimal('abc')).toBe(false);
  });

  it('builds schedule frequency configs per RC-06', () => {
    expect(buildFrequencyConfig('irregular', 'day', '15', '2')).toBeNull();
    expect(buildFrequencyConfig('monthly', 'day', '15', '3')).toEqual({ due_day: 15 });
    expect(buildFrequencyConfig('monthly', 'last', '99', '')).toEqual({ due_day: 'last' });
    expect(buildFrequencyConfig('quarterly', 'day', '10', '2')).toEqual({
      due_day: 10,
      anchor_month: 2,
    });
    expect(buildFrequencyConfig('annual', 'last', '1', '12')).toEqual({
      due_day: 'last',
      anchor_month: 12,
    });
    expect(buildFrequencyConfig('monthly', 'day', '29', '')).toBeNull();
    expect(buildFrequencyConfig('annual', 'day', '15', '')).toBeNull();
  });

  it('filters eligible accounts, categories, and insurance loans while retaining unchanged links on edit', () => {
    expect(eligibleAccountsForRecurring(ACCOUNTS, 'MDL').map((a) => a.id)).toEqual(['acc-1']);
    expect(eligibleAccountsForRecurring(ACCOUNTS, 'MDL', 'acc-2').map((a) => a.id)).toEqual([
      'acc-1',
      'acc-2',
    ]);

    expect(eligibleExpenseCategories(CATEGORIES).map((c) => c.id)).toEqual(['cat-exp']);
    expect(eligibleExpenseCategories(CATEGORIES, 'cat-del').map((c) => c.id)).toEqual([
      'cat-exp',
      'cat-del',
    ]);

    expect(eligibleLoansForInsurance(LOANS, 'MDL').map((l) => l.id)).toEqual([
      'loan-active-mdl',
      'loan-paused-mdl',
    ]);
    expect(eligibleLoansForInsurance(LOANS, 'MDL', 'loan-paid-mdl').map((l) => l.id)).toEqual([
      'loan-active-mdl',
      'loan-paused-mdl',
      'loan-paid-mdl',
    ]);
  });

  it('enforces LD-12 account recording and reversal permissions', () => {
    expect(canRecordOnAccount(ACCOUNTS[0], 'm-1', false, true)).toBe(true);
    expect(canRecordOnAccount(ACCOUNTS[0], 'm-2', false, true)).toBe(false);
    expect(canRecordOnAccount(ACCOUNTS[0], 'm-2', true, false)).toBe(true);
    expect(canRecordOnAccount(ACCOUNTS[1], 'm-2', true, true)).toBe(false);
    expect(canReverseOnAccount(ACCOUNTS[1], 'm-2', false, true)).toBe(true);
    expect(canReverseOnAccount(ACCOUNTS[1], 'm-1', false, true)).toBe(false);
  });

  it('handles known and unknown wire enums gracefully', () => {
    const unknown = 'future_value' as UnknownWireValue;
    expect(recurringKindLabelKey('insurance')).toBe('recurring.kind.insurance');
    expect(recurringKindLabelKey(unknown)).toBe('common.unknownValue');
    expect(paymentFrequencyLabelKey('quarterly')).toBe('recurring.frequency.quarterly');
    expect(paymentFrequencyLabelKey(unknown)).toBe('common.unknownValue');

    const knownItem: Pick<RecurringPaymentResponse, 'kind' | 'frequency'> = {
      kind: 'utility',
      frequency: 'monthly',
    };
    expect(hasKnownRecurringEnums(knownItem)).toBe(true);
    expect(hasKnownRecurringEnums({ kind: unknown, frequency: 'monthly' })).toBe(false);

    const baseRecord: RecurringPaymentRecordResponse = {
      id: 'rec-1',
      recurring_payment_id: 'rp-1',
      actual_amount: { amount: '100.00', currency: 'MDL' },
      paid_date: '2026-12-14',
      payment_account_id: 'acc-1',
      category_id: 'cat-exp',
      recorded_by: 'm-1',
      prev_next_due_date: '2026-12-15',
      ledger_status: 'ledgerized',
      linked_transaction_id: null,
      reversed_at: null,
      reversed_by: null,
      reversal_transaction_id: null,
      idempotency_key: 'k-1',
      created_at: '2026-12-14T10:00:00Z',
    };
    expect(recordBadgeFor(baseRecord)).toBe('ledgerized');
    expect(recordBadgeFor({ ...baseRecord, reversed_at: '2026-12-15T00:00:00Z' })).toBe('reversed');
    expect(
      recordBadgeFor({ ...baseRecord, ledger_status: 'failed', reversed_at: '2026-12-15T00:00:00Z' }),
    ).toBe('failed');
    expect(recordBadgeFor({ ...baseRecord, ledger_status: unknown })).toBe('unknown');
  });
});
