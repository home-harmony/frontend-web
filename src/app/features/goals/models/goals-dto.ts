import * as z from 'zod/mini';
import {
  extensibleEnum,
  responseParser,
  type WireType,
} from '../../../core/http/utils/response-schema';
import { MoneySchema } from '../../../shared/models/financial-schema';
import { cursorPageSchema } from '../../../shared/utils/cursor-page-schema';

/**
 * Wire contracts of `planning_service` (api-design.md §2.8, `SG-01..36`).
 *
 * Responses use `zod/mini` (ADR-0025 rule 17): unknown keys are stripped, extensible enums preserve
 * unknown server values as `UnknownWireValue`, and monetary/percent fields stay decimal strings.
 */

// ─── Enums ───────────────────────────────────────────────────────────────────

export const GOAL_STATUSES = ['in_progress', 'achieved', 'cancelled'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const GOAL_PACES = ['on_track', 'behind', 'no_target_date', 'achieved'] as const;
export type GoalPace = (typeof GOAL_PACES)[number];

/** `failed` means reconciliation sweep gave up after 8 republishes (`SG-36`). */
export const GOAL_LEDGER_STATUSES = ['not_applicable', 'pending', 'ledgerized', 'failed'] as const;
export type GoalLedgerStatus = (typeof GOAL_LEDGER_STATUSES)[number];

// ─── Goals ───────────────────────────────────────────────────────────────────

export const GoalResponseSchema = z.object({
  id: z.string(),
  family_id: z.string(),
  name: z.string(),
  target_amount: MoneySchema,
  target_date: z.nullable(z.string()),
  linked_account_id: z.nullable(z.string()),
  color: z.nullable(z.string()),
  icon: z.nullable(z.string()),
  status: extensibleEnum(GOAL_STATUSES),
  current_saved: MoneySchema,
  /** Decimal string, half-even 2 dp, uncapped (`SG-25`). */
  progress_percent: z.string(),
  pace: z.nullable(extensibleEnum(GOAL_PACES)),
  required_monthly_contribution: z.nullable(MoneySchema),
  created_at: z.string(),
  deleted_at: z.nullable(z.string()),
});
export type GoalResponse = WireType<typeof GoalResponseSchema>;

export const ListGoalsResponseSchema = z.object({
  items: z.array(GoalResponseSchema),
});
export type ListGoalsResponse = WireType<typeof ListGoalsResponseSchema>;

// ─── Contributions ───────────────────────────────────────────────────────────

export const GoalContributionResponseSchema = z.object({
  id: z.string(),
  goal_id: z.string(),
  amount: MoneySchema,
  contributed_date: z.string(),
  source_account_id: z.nullable(z.string()),
  destination_account_id: z.nullable(z.string()),
  recorded_by: z.string(),
  note: z.nullable(z.string()),
  ledger_status: extensibleEnum(GOAL_LEDGER_STATUSES),
  linked_transaction_id: z.nullable(z.string()),
  reversed_at: z.nullable(z.string()),
  reversed_by: z.nullable(z.string()),
  reversal_transaction_id: z.nullable(z.string()),
  idempotency_key: z.string(),
  created_at: z.string(),
});
export type GoalContributionResponse = WireType<typeof GoalContributionResponseSchema>;

export const GoalContributionPageSchema = cursorPageSchema(GoalContributionResponseSchema);
export type GoalContributionPage = WireType<typeof GoalContributionPageSchema>;

// ─── Requests ────────────────────────────────────────────────────────────────

interface MoneyInput {
  readonly amount: string;
  readonly currency: string;
}

export interface CreateGoalRequest {
  readonly name: string;
  readonly target_amount: MoneyInput;
  readonly target_date?: string | null;
  readonly linked_account_id?: string | null;
  readonly color?: string | null;
  readonly icon?: string | null;
}

export interface UpdateGoalRequest extends CreateGoalRequest {
  readonly status?: GoalStatus;
}

export interface RecordContributionRequest {
  readonly amount: MoneyInput;
  readonly contributed_date: string;
  readonly source_account_id?: string | null;
  readonly note?: string | null;
  readonly idempotency_key: string;
}

// ─── Parsers ─────────────────────────────────────────────────────────────────

export const parseListGoalsResponse = responseParser(ListGoalsResponseSchema, 'ListGoalsResponse');
export const parseGoalResponse = responseParser(GoalResponseSchema, 'GoalResponse');
export const parseGoalContributionResponse = responseParser(
  GoalContributionResponseSchema,
  'GoalContributionResponse',
);
export const parseGoalContributionPage = responseParser(
  GoalContributionPageSchema,
  'GoalContributionPage',
);
