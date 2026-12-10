import type {
  AccountKind,
  PositiveMoneyDto,
  SignedMoneyDto,
} from '../../../shared/models/financial';

export interface AccountResponse {
  readonly id: string;
  readonly family_id: string;
  readonly owner_member_id: string;
  readonly name: string;
  readonly kind: AccountKind;
  readonly currency: string;
  readonly opening_balance: SignedMoneyDto;
  readonly current_balance: SignedMoneyDto;
  readonly credit_limit: PositiveMoneyDto | null;
  readonly last_four: string | null;
  readonly bank_name: string | null;
  readonly color: string | null;
  readonly included_in_budget: boolean;
  readonly created_at: string;
  readonly deleted_at: string | null;
}

export interface ListAccountsResponse {
  readonly items: readonly AccountResponse[];
}

export interface CreateAccountRequest {
  readonly name: string;
  readonly kind: AccountKind;
  readonly currency: string;
  readonly opening_balance?: string | null;
  readonly credit_limit?: string | null;
  readonly last_four?: string | null;
  readonly bank_name?: string | null;
  readonly color?: string | null;
  readonly included_in_budget: boolean;
  readonly owner_member_id?: string | null;
}

export interface UpdateAccountRequest {
  readonly name: string;
  readonly credit_limit?: string | null;
  readonly last_four?: string | null;
  readonly bank_name?: string | null;
  readonly color?: string | null;
  readonly included_in_budget: boolean;
}

export interface AccountSnapshotResponse {
  readonly id: string;
  readonly account_id: string;
  readonly year_month: string;
  readonly closing_balance: SignedMoneyDto;
  readonly as_of: string;
  readonly computed_at: string;
}
