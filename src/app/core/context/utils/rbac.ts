import { ALL_PERMISSIONS, type Permission, type Role } from '../models/rbac';

const CHILD_PERMISSIONS: readonly Permission[] = [
  'record_own_transactions',
  'manage_own_accounts',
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

export function canRoleRecordTransactions(
  role: Role | null,
  customPermissions: readonly Permission[],
): boolean {
  return (
    roleHasPermission(role, customPermissions, 'record_own_transactions') ||
    roleHasPermission(role, customPermissions, 'record_any_transaction')
  );
}
