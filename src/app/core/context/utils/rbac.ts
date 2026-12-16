import { ALL_PERMISSIONS, type Permission, type Role } from '../models/rbac';

const CHILD_PERMISSIONS: readonly Permission[] = [
  'record_own_transactions',
  'manage_own_accounts',
  'view_goals',
] as const;

const CHILD_PERMISSION_SET: ReadonlySet<Permission> = new Set<Permission>(CHILD_PERMISSIONS);

export function defaultPermissionsForRole(role: Role): readonly Permission[] {
  switch (role) {
    case 'owner':
    case 'member':
      return ALL_PERMISSIONS;
    case 'child':
      return CHILD_PERMISSIONS;
    case 'guest':
      return [];
  }
}

export function roleHasPermission(
  role: Role | null,
  customPermissions: readonly Permission[],
  permission: Permission,
): boolean {
  if (!role) {
    return false;
  }
  switch (role) {
    case 'owner':
    case 'member':
      return true;
    case 'child':
      return CHILD_PERMISSION_SET.has(permission);
    case 'guest':
      return customPermissions.includes(permission);
  }
}

export function canRoleAccessAccounts(
  role: Role | null,
  customPermissions: readonly Permission[],
): boolean {
  return (
    roleHasPermission(role, customPermissions, 'view_all_accounts') ||
    roleHasPermission(role, customPermissions, 'manage_own_accounts')
  );
}

export function canRoleAccessLedger(
  role: Role | null,
  customPermissions: readonly Permission[],
): boolean {
  return (
    roleHasPermission(role, customPermissions, 'view_all_transactions') ||
    roleHasPermission(role, customPermissions, 'record_own_transactions') ||
    roleHasPermission(role, customPermissions, 'record_any_transaction')
  );
}

/**
 * Loan and loan-kind writes need `ManageLoans`, which only Owner and Member hold; a Guest cannot be
 * granted it (api-design.md §2.5, `S4-P0-6`). Recording a payment is gated per payer account instead.
 */
export function canRoleManageLoans(role: Role | null): boolean {
  return role === 'owner' || role === 'member';
}

/**
 * Recurring item writes (`POST/PUT/DELETE /recurring`) need `ManageRecurring`, held by Owner and
 * Member (`S6-P0-12`, `RC-32`). Recording/reversing also checks account recording rights.
 */
export function canRoleManageRecurring(role: Role | null): boolean {
  return role === 'owner' || role === 'member';
}

/**
 * Creating a monthly draft, editing envelopes, and approving need `ManageBudget`, held exclusively
 * by the family Owner (`ADR-0013`, `BG-39`).
 */
export function canRoleManageBudget(role: Role | null): boolean {
  return role === 'owner';
}

/**
 * Creating, editing, cancelling, and deleting goals need `ManageGoals`, held by Owner and Member
 * (`SG-31`).
 */
export function canRoleManageGoals(role: Role | null): boolean {
  return role === 'owner' || role === 'member';
}

/**
 * Recording/reversing goal contributions needs `ContributeToGoal`, held by Owner, Member, and Child
 * (`SG-32`, `SG-33`). A Child may contribute only from own accounts or with no source account.
 */
export function canRoleContributeToGoal(role: Role | null): boolean {
  return role === 'owner' || role === 'member' || role === 'child';
}

export function canRoleRecordTransactions(
  role: Role | null,
  customPermissions: readonly Permission[],
): boolean {
  return (
    roleHasPermission(role, customPermissions, 'record_own_transactions') ||
    roleHasPermission(role, customPermissions, 'record_any_transaction')
  );
}
