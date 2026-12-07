import type { Role } from '../../../core/context/models/rbac';
import type { AccountResponse } from '../models/accounts-dto';

const SIGNED_DECIMAL_PATTERN = /^[+-]?\d+(?:\.\d{1,4})?$/;
const UNSIGNED_DECIMAL_PATTERN = /^\d+(?:\.\d{1,4})?$/;
const LAST_FOUR_PATTERN = /^\d{4}$/;

export const ACCOUNT_COLOR_SWATCHES: readonly string[] = [
  '#2F6F4E',
  '#2A628F',
  '#B84A39',
  '#8D6E2F',
  '#6B5B95',
  '#4A5568',
] as const;

export function canManageAccount(
  account: AccountResponse,
  role: Role | null,
  activeMemberId: string | null,
  canManageOwnAccounts: boolean,
): boolean {
  if (account.deleted_at !== null || !role) {
    return false;
  }
  if (role === 'owner') {
    return true;
  }
  return canManageOwnAccounts && activeMemberId !== null && account.owner_member_id === activeMemberId;
}

export function canAssignAccountOwner(role: Role | null): boolean {
  return role === 'owner';
}

export function isValidDecimalInput(raw: string, allowNegative: boolean): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  return allowNegative
    ? SIGNED_DECIMAL_PATTERN.test(trimmed)
    : UNSIGNED_DECIMAL_PATTERN.test(trimmed);
}

/** Mirrors backend `PositiveMoney`: a credit limit must be strictly greater than zero. */
export function isValidCreditLimitInput(raw: string): boolean {
  return isValidDecimalInput(raw, false) && /[1-9]/.test(raw);
}

export function isValidLastFourInput(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length === 0 || LAST_FOUR_PATTERN.test(trimmed);
}
