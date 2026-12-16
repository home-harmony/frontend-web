import { ALL_PERMISSIONS, type Permission } from '../models/rbac';
import {
  canRoleAccessAccounts,
  canRoleAccessLedger,
  canRoleContributeToGoal,
  canRoleManageBudget,
  canRoleManageGoals,
  canRoleManageLoans,
  canRoleManageRecurring,
  canRoleRecordTransactions,
  defaultPermissionsForRole,
  roleHasPermission,
} from './rbac';

describe('rbac policy utils', () => {
  it('returns canonical default permissions per role', () => {
    expect(defaultPermissionsForRole('owner')).toEqual(ALL_PERMISSIONS);
    expect(defaultPermissionsForRole('member')).toEqual(ALL_PERMISSIONS);
    expect(defaultPermissionsForRole('child')).toEqual([
      'record_own_transactions',
      'manage_own_accounts',
      'view_goals',
    ]);
    expect(defaultPermissionsForRole('guest')).toEqual([]);
  });

  it('grants all 10 permissions to owner and member regardless of custom array', () => {
    for (const role of ['owner', 'member'] as const) {
      for (const perm of ALL_PERMISSIONS) {
        expect(roleHasPermission(role, [], perm)).toBe(true);
      }
      expect(canRoleAccessAccounts(role, [])).toBe(true);
      expect(canRoleAccessLedger(role, [])).toBe(true);
      expect(canRoleRecordTransactions(role, [])).toBe(true);
    }
  });

  it('restricts child to own accounts, own transactions, and goals even if extra permissions are injected', () => {
    for (const perm of ALL_PERMISSIONS) {
      const expected =
        perm === 'record_own_transactions' ||
        perm === 'manage_own_accounts' ||
        perm === 'view_goals';
      expect(roleHasPermission('child', ALL_PERMISSIONS, perm)).toBe(expected);
    }
    expect(canRoleAccessAccounts('child', [])).toBe(true);
    expect(canRoleAccessLedger('child', [])).toBe(true);
    expect(canRoleRecordTransactions('child', [])).toBe(true);
  });

  it('evaluates guest strictly against assigned custom permissions', () => {
    for (const perm of ALL_PERMISSIONS) {
      expect(roleHasPermission('guest', [], perm)).toBe(false);
    }
    expect(canRoleAccessAccounts('guest', [])).toBe(false);
    expect(canRoleAccessLedger('guest', [])).toBe(false);
    expect(canRoleRecordTransactions('guest', [])).toBe(false);

    const viewOnlyAccounts: readonly Permission[] = ['view_all_accounts', 'view_loans'];
    expect(canRoleAccessAccounts('guest', viewOnlyAccounts)).toBe(true);
    expect(canRoleAccessLedger('guest', viewOnlyAccounts)).toBe(false);
    expect(canRoleRecordTransactions('guest', viewOnlyAccounts)).toBe(false);
    expect(roleHasPermission('guest', viewOnlyAccounts, 'view_loans')).toBe(true);

    const viewOnlyLedger: readonly Permission[] = ['view_all_transactions'];
    expect(canRoleAccessAccounts('guest', viewOnlyLedger)).toBe(false);
    expect(canRoleAccessLedger('guest', viewOnlyLedger)).toBe(true);
    expect(canRoleRecordTransactions('guest', viewOnlyLedger)).toBe(false);

    const recorder: readonly Permission[] = ['record_own_transactions'];
    expect(canRoleAccessLedger('guest', recorder)).toBe(true);
    expect(canRoleRecordTransactions('guest', recorder)).toBe(true);

    const scopedSprint6: readonly Permission[] = ['view_recurring', 'view_budget', 'view_goals'];
    expect(roleHasPermission('guest', scopedSprint6, 'view_recurring')).toBe(true);
    expect(roleHasPermission('guest', scopedSprint6, 'view_budget')).toBe(true);
    expect(roleHasPermission('guest', scopedSprint6, 'view_goals')).toBe(true);
  });

  it('grants loan and recurring management to owner and member only, and budget management to owner only', () => {
    expect(canRoleManageLoans('owner')).toBe(true);
    expect(canRoleManageLoans('member')).toBe(true);
    expect(canRoleManageLoans('child')).toBe(false);
    expect(canRoleManageLoans('guest')).toBe(false);
    expect(canRoleManageLoans(null)).toBe(false);

    expect(canRoleManageRecurring('owner')).toBe(true);
    expect(canRoleManageRecurring('member')).toBe(true);
    expect(canRoleManageRecurring('child')).toBe(false);
    expect(canRoleManageRecurring('guest')).toBe(false);
    expect(canRoleManageRecurring(null)).toBe(false);

    expect(canRoleManageBudget('owner')).toBe(true);
    expect(canRoleManageBudget('member')).toBe(false);
    expect(canRoleManageBudget('child')).toBe(false);
    expect(canRoleManageBudget('guest')).toBe(false);
    expect(canRoleManageBudget(null)).toBe(false);

    expect(canRoleManageGoals('owner')).toBe(true);
    expect(canRoleManageGoals('member')).toBe(true);
    expect(canRoleManageGoals('child')).toBe(false);
    expect(canRoleManageGoals('guest')).toBe(false);
    expect(canRoleManageGoals(null)).toBe(false);

    expect(canRoleContributeToGoal('owner')).toBe(true);
    expect(canRoleContributeToGoal('member')).toBe(true);
    expect(canRoleContributeToGoal('child')).toBe(true);
    expect(canRoleContributeToGoal('guest')).toBe(false);
    expect(canRoleContributeToGoal(null)).toBe(false);
  });

  it('denies everything when role is null', () => {
    expect(roleHasPermission(null, ALL_PERMISSIONS, 'view_all_accounts')).toBe(false);
    expect(canRoleAccessAccounts(null, ALL_PERMISSIONS)).toBe(false);
    expect(canRoleAccessLedger(null, ALL_PERMISSIONS)).toBe(false);
    expect(canRoleRecordTransactions(null, ALL_PERMISSIONS)).toBe(false);
  });
});
