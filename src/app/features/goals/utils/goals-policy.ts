import { knownWireValue } from '../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../core/i18n/models/messages-en';
import type { AccountLookupItem } from '../../../shared/models/account-lookup';
import { DECIMAL_SCALE, decimalToScaledUnits } from '../../../shared/utils/decimal-format';
import {
  GOAL_LEDGER_STATUSES,
  GOAL_PACES,
  GOAL_STATUSES,
  type GoalContributionResponse,
  type GoalResponse,
} from '../models/goals-dto';

export const GOAL_NAME_MAX = 200;
export const GOAL_ICON_MAX = 50;
export const CONTRIBUTION_NOTE_MAX = 200;
export const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MONEY_PATTERN = /^\d+(?:\.\d{1,4})?$/;

export type GoalContributionBadge =
  | 'not_applicable'
  | 'pending'
  | 'ledgerized'
  | 'failed'
  | 'reversed'
  | 'unknown';

/** Validates a positive unsigned decimal string without float coercion (`SG-03`, `SG-12`). */
export function isValidPositiveDecimal(raw: string): boolean {
  const trimmed = raw.trim();
  return MONEY_PATTERN.test(trimmed) && /[1-9]/.test(trimmed);
}

/** Clamps uncapped `progress_percent` to `0..=100` integer bar width via `bigint` (`SG-25`). */
export function goalProgressBarWidth(progressPercent: string): number {
  const units = decimalToScaledUnits(progressPercent);
  if (units <= 0n) {
    return 0;
  }
  const whole = units / DECIMAL_SCALE;
  return whole >= 100n ? 100 : Number(whole);
}

/** Localized label key for `GoalStatus`, with unknown-value fallback (ADR-0025). */
export function goalStatusLabelKey(status: GoalResponse['status']): TranslationKey {
  const known = knownWireValue(GOAL_STATUSES, status);
  return known ? `goals.status.${known}` : 'common.unknownValue';
}

/** Localized label key for `GoalPace`, or `'common.unknownValue'` for unknown server values. */
export function goalPaceLabelKey(pace: GoalResponse['pace']): TranslationKey | null {
  if (pace === null) {
    return null;
  }
  const known = knownWireValue(GOAL_PACES, pace);
  return known ? `goals.pace.${known}` : 'common.unknownValue';
}

/** Edit dialog is offered only when the goal's status is one this client understands. */
export function hasKnownGoalStatus(goal: Pick<GoalResponse, 'status'>): boolean {
  return knownWireValue(GOAL_STATUSES, goal.status) !== null;
}

/** Ledger badge state for a goal contribution; failed sync stays visible as `'failed'`. */
export function contributionBadgeFor(
  contribution: GoalContributionResponse,
): GoalContributionBadge {
  const status = knownWireValue(GOAL_LEDGER_STATUSES, contribution.ledger_status) ?? 'unknown';
  return contribution.reversed_at !== null && status !== 'failed' ? 'reversed' : status;
}

/**
 * Active accounts matching the goal currency (`SG-05`), plus `currentLinkedId` when editing so an
 * unchanged account remains visible.
 */
export function eligibleGoalAccounts(
  accounts: readonly AccountLookupItem[],
  currency: string,
  currentLinkedId?: string | null,
): readonly AccountLookupItem[] {
  return accounts.filter(
    (account) =>
      account.currency === currency &&
      (account.deleted_at === null || (currentLinkedId != null && account.id === currentLinkedId)),
  );
}

/**
 * Accounts from which the caller may fund a contribution (`SG-14`, `SG-32`):
 * same currency as the goal, active, not the goal's destination account (`SAME_ACCOUNT_TRANSFER`),
 * and owned by `Child` or covered by `record_any_transaction`.
 */
export function eligibleContributionSourceAccounts(
  accounts: readonly AccountLookupItem[],
  currency: string,
  linkedAccountId: string | null,
  memberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): readonly AccountLookupItem[] {
  return accounts.filter((account) => {
    if (account.currency !== currency || account.deleted_at !== null) {
      return false;
    }
    if (linkedAccountId !== null && account.id === linkedAccountId) {
      return false;
    }
    return hasAccountRights(account, memberId, canRecordAny, canRecordOwn);
  });
}

/**
 * Whether caller can reverse `contribution` (`SG-32`, `SG-33`):
 * - Must hold `ContributeToGoal`
 * - Contributions without a source account are reversible by any contributor (`Owner`, `Member`, `Child`)
 * - Contributions with a source account check account recording rights (even if soft-deleted)
 */
export function canReverseContribution(
  contribution: Pick<GoalContributionResponse, 'source_account_id'>,
  accountsById: ReadonlyMap<string, AccountLookupItem>,
  memberId: string | null,
  canContribute: boolean,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): boolean {
  if (!canContribute) {
    return false;
  }
  if (contribution.source_account_id === null) {
    return true;
  }
  const account = accountsById.get(contribution.source_account_id);
  return account ? hasAccountRights(account, memberId, canRecordAny, canRecordOwn) : false;
}

function hasAccountRights(
  account: Pick<AccountLookupItem, 'owner_member_id'>,
  memberId: string | null,
  canRecordAny: boolean,
  canRecordOwn: boolean,
): boolean {
  return canRecordAny || (canRecordOwn && memberId !== null && account.owner_member_id === memberId);
}

/** Today's UTC calendar date (`YYYY-MM-DD`). */
export function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Generates a v4 UUID idempotency key for contribution submissions (`SG-22`, `SG-23`). */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = (): string => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}
