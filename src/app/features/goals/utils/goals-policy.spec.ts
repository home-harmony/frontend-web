import type { UnknownWireValue } from '../../../core/http/utils/response-schema';
import type { AccountLookupItem } from '../../../shared/models/account-lookup';
import type { GoalContributionResponse, GoalResponse } from '../models/goals-dto';
import {
  canReverseContribution,
  contributionBadgeFor,
  eligibleContributionSourceAccounts,
  eligibleGoalAccounts,
  goalPaceLabelKey,
  goalProgressBarWidth,
  goalStatusLabelKey,
  hasKnownGoalStatus,
  isValidPositiveDecimal,
} from './goals-policy';

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: 'acc-goal-eur',
    owner_member_id: 'm-owner',
    name: 'Vacation EUR Vault',
    kind: 'bank_account',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: null,
  },
  {
    id: 'acc-child-eur',
    owner_member_id: 'm-child',
    name: 'Child EUR Wallet',
    kind: 'cash',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: null,
  },
  {
    id: 'acc-member-eur',
    owner_member_id: 'm-member',
    name: 'Parent EUR Card',
    kind: 'debit_card',
    currency: 'EUR',
    last_four: '1234',
    color: null,
    deleted_at: null,
  },
  {
    id: 'acc-deleted-child-eur',
    owner_member_id: 'm-child',
    name: 'Closed Child EUR',
    kind: 'cash',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc-mdl',
    owner_member_id: 'm-child',
    name: 'Child MDL',
    kind: 'cash',
    currency: 'MDL',
    last_four: null,
    color: null,
    deleted_at: null,
  },
];

describe('goals-policy', () => {
  it('validates positive decimals and clamps progress bar width with bigint precision', () => {
    expect(isValidPositiveDecimal('1200.00')).toBe(true);
    expect(isValidPositiveDecimal('0.01')).toBe(true);
    expect(isValidPositiveDecimal('0.00')).toBe(false);
    expect(isValidPositiveDecimal('-5.00')).toBe(false);

    expect(goalProgressBarWidth('0.00')).toBe(0);
    expect(goalProgressBarWidth('8.33')).toBe(8);
    expect(goalProgressBarWidth('100.00')).toBe(100);
    expect(goalProgressBarWidth('112.50')).toBe(100);
  });

  it('filters destination and source accounts per SG-05, SG-14, and Child SG-32 ownership rules', () => {
    expect(eligibleGoalAccounts(ACCOUNTS, 'EUR').map((a) => a.id)).toEqual([
      'acc-goal-eur',
      'acc-child-eur',
      'acc-member-eur',
    ]);
    expect(eligibleGoalAccounts(ACCOUNTS, 'EUR', 'acc-deleted-child-eur').map((a) => a.id)).toEqual([
      'acc-goal-eur',
      'acc-child-eur',
      'acc-member-eur',
      'acc-deleted-child-eur',
    ]);

    // Child contributing to acc-goal-eur sees only own active EUR account (excluding goal destination & parent account)
    expect(
      eligibleContributionSourceAccounts(
        ACCOUNTS,
        'EUR',
        'acc-goal-eur',
        'm-child',
        false,
        true,
      ).map((a) => a.id),
    ).toEqual(['acc-child-eur']);

    // Member with RecordAnyTransaction sees both active EUR non-destination accounts
    expect(
      eligibleContributionSourceAccounts(
        ACCOUNTS,
        'EUR',
        'acc-goal-eur',
        'm-member',
        true,
        true,
      ).map((a) => a.id),
    ).toEqual(['acc-child-eur', 'acc-member-eur']);
  });

  it('enforces SG-33 contribution reversal rules across Child, Member, Guest, and soft-deleted source accounts', () => {
    const accountsMap = new Map(ACCOUNTS.map((a) => [a.id, a]));

    expect(canReverseContribution({ source_account_id: null }, accountsMap, 'm-child', true, false, true)).toBe(true);
    expect(canReverseContribution({ source_account_id: 'acc-deleted-child-eur' }, accountsMap, 'm-child', true, false, true)).toBe(true);
    expect(canReverseContribution({ source_account_id: 'acc-member-eur' }, accountsMap, 'm-child', true, false, true)).toBe(false);
    expect(canReverseContribution({ source_account_id: 'acc-child-eur' }, accountsMap, 'm-member', true, true, true)).toBe(true);
    expect(canReverseContribution({ source_account_id: null }, accountsMap, 'm-guest', false, false, false)).toBe(false);
  });

  it('handles known and unknown enum values with safe fallbacks', () => {
    const unknown = 'future_value' as UnknownWireValue;
    expect(goalStatusLabelKey('achieved')).toBe('goals.status.achieved');
    expect(goalStatusLabelKey(unknown)).toBe('common.unknownValue');
    expect(goalPaceLabelKey('behind')).toBe('goals.pace.behind');
    expect(goalPaceLabelKey(null)).toBeNull();
    expect(goalPaceLabelKey(unknown)).toBe('common.unknownValue');

    const goal: Pick<GoalResponse, 'status'> = { status: 'in_progress' };
    expect(hasKnownGoalStatus(goal)).toBe(true);
    expect(hasKnownGoalStatus({ status: unknown })).toBe(false);

    const baseContribution: GoalContributionResponse = {
      id: 'c-1',
      goal_id: 'g-1',
      amount: { amount: '50.00', currency: 'EUR' },
      contributed_date: '2026-12-14',
      source_account_id: null,
      destination_account_id: null,
      recorded_by: 'm-1',
      note: null,
      ledger_status: 'not_applicable',
      linked_transaction_id: null,
      reversed_at: null,
      reversed_by: null,
      reversal_transaction_id: null,
      idempotency_key: 'k-1',
      created_at: '2026-12-14T00:00:00Z',
    };
    expect(contributionBadgeFor(baseContribution)).toBe('not_applicable');
    expect(contributionBadgeFor({ ...baseContribution, reversed_at: '2026-12-15T00:00:00Z' })).toBe('reversed');
    expect(
      contributionBadgeFor({
        ...baseContribution,
        ledger_status: 'failed',
        reversed_at: '2026-12-15T00:00:00Z',
      }),
    ).toBe('failed');
    expect(contributionBadgeFor({ ...baseContribution, ledger_status: unknown })).toBe('unknown');
  });
});
