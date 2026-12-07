import type { AccountResponse } from '../models/accounts-dto';
import {
  canAssignAccountOwner,
  canManageAccount,
  isValidCreditLimitInput,
  isValidDecimalInput,
  isValidLastFourInput,
} from './account-policy';

function makeAccount(overrides: Partial<AccountResponse> = {}): AccountResponse {
  return {
    id: 'acc-1',
    family_id: 'fam-1',
    owner_member_id: 'm-owner',
    name: 'MAIB Card',
    kind: 'debit_card',
    currency: 'MDL',
    opening_balance: { amount: '0.00', currency: 'MDL' },
    current_balance: { amount: '100.00', currency: 'MDL' },
    credit_limit: null,
    last_four: '4821',
    bank_name: 'MAIB',
    color: '#2F6F4E',
    included_in_budget: true,
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
    ...overrides,
  };
}

describe('account-policy', () => {
  it('enforces ownership and Owner override rules for account mutations', () => {
    const memberAccount = makeAccount({ owner_member_id: 'm-member' });
    const deletedAccount = makeAccount({ owner_member_id: 'm-owner', deleted_at: '2026-12-01T10:00:00Z' });

    expect(canManageAccount(memberAccount, 'owner', 'm-owner', true)).toBe(true);
    expect(canManageAccount(memberAccount, 'member', 'm-member', true)).toBe(true);
    expect(canManageAccount(memberAccount, 'member', 'm-other-member', true)).toBe(false);
    expect(canManageAccount(memberAccount, 'child', 'm-member', true)).toBe(true);
    expect(canManageAccount(memberAccount, 'child', 'm-child', true)).toBe(false);
    expect(canManageAccount(memberAccount, 'guest', 'm-member', false)).toBe(false);
    expect(canManageAccount(deletedAccount, 'owner', 'm-owner', true)).toBe(false);
  });

  it('restricts owner assignment exclusively to Owner', () => {
    expect(canAssignAccountOwner('owner')).toBe(true);
    expect(canAssignAccountOwner('member')).toBe(false);
    expect(canAssignAccountOwner('child')).toBe(false);
    expect(canAssignAccountOwner('guest')).toBe(false);
    expect(canAssignAccountOwner(null)).toBe(false);
  });

  it('validates decimal strings and last_four digits without JS float parsing', () => {
    expect(isValidDecimalInput('0.00', true)).toBe(true);
    expect(isValidDecimalInput('-12500.4567', true)).toBe(true);
    expect(isValidDecimalInput('-100', false)).toBe(false);
    expect(isValidDecimalInput('20000.00', false)).toBe(true);
    expect(isValidDecimalInput('12.12345', true)).toBe(false);
    expect(isValidDecimalInput('abc', true)).toBe(false);

    // Credit limit mirrors backend `PositiveMoney` (> 0).
    expect(isValidCreditLimitInput('20000.00')).toBe(true);
    expect(isValidCreditLimitInput('0.0001')).toBe(true);
    expect(isValidCreditLimitInput('0')).toBe(false);
    expect(isValidCreditLimitInput('0.00')).toBe(false);
    expect(isValidCreditLimitInput('-100')).toBe(false);
    expect(isValidCreditLimitInput('1.12345')).toBe(false);

    expect(isValidLastFourInput('')).toBe(true);
    expect(isValidLastFourInput('4821')).toBe(true);
    expect(isValidLastFourInput('482')).toBe(false);
    expect(isValidLastFourInput('48a1')).toBe(false);
  });
});
