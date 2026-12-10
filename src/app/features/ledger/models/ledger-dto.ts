import type {
  CategoryKind,
  PositiveMoneyDto,
  SignedMoneyDto,
  TransactionKind,
} from '../../../shared/models/financial';

export type CreatableTransactionKind = 'expense' | 'income' | 'transfer' | 'cash_withdrawal';

/** Why a mutation target is no longer current: deleted or already superseded by an amendment. */
export type StaleTransactionReason = 'deleted' | 'amended';

export interface CategoryResponse {
  readonly id: string;
  readonly family_id: string | null;
  readonly is_system: boolean;
  readonly name: string;
  readonly kind: CategoryKind;
  readonly icon: string | null;
  readonly color: string | null;
  readonly deleted_at: string | null;
}

export interface ListCategoriesResponse {
  readonly items: readonly CategoryResponse[];
}

export interface CreateCategoryRequest {
  readonly name: string;
  readonly kind: CategoryKind;
  readonly icon?: string | null;
  readonly color?: string | null;
}

export interface UpdateCategoryRequest {
  readonly name: string;
  readonly icon?: string | null;
  readonly color?: string | null;
}

export interface MoneyInput {
  readonly amount: string;
  readonly currency: string;
}

export interface CreateTransactionRequest {
  readonly kind: CreatableTransactionKind;
  readonly amount: MoneyInput;
  readonly destination_amount?: MoneyInput | null;
  readonly source_account_id?: string | null;
  readonly destination_account_id?: string | null;
  readonly category_id?: string | null;
  readonly tags: readonly string[];
  readonly description?: string | null;
  readonly occurred_at: string;
  readonly idempotency_key: string;
}

export type AmendTransactionRequest = CreateTransactionRequest;

export interface TransactionResponse {
  readonly id: string;
  readonly family_id: string;
  readonly recorded_by: string;
  readonly kind: TransactionKind;
  readonly amount: PositiveMoneyDto;
  readonly destination_amount: PositiveMoneyDto | null;
  readonly source_account_id: string | null;
  readonly destination_account_id: string | null;
  readonly category_id: string | null;
  readonly amendment_of_id: string | null;
  readonly tags: readonly string[];
  readonly description: string | null;
  readonly implied_rate: string | null;
  readonly fx_spread: SignedMoneyDto | null;
  readonly occurred_at: string;
  readonly created_at: string;
  readonly idempotency_key: string;
  readonly deleted_at: string | null;
}

/**
 * One `GET /transactions` row. The flags are computed by the backend for the calling member with
 * the same guard as amend/delete (`LD-25`); they are advisory, so races still surface as 409/410.
 */
export interface TransactionListItem extends TransactionResponse {
  readonly is_amended: boolean;
  readonly can_amend: boolean;
  readonly can_delete: boolean;
}

export interface AmendTransactionResponse {
  readonly reversal: TransactionResponse;
  readonly corrected: TransactionResponse;
}

export interface ListTransactionsParams {
  readonly cursor?: string | null;
  readonly limit?: number;
  readonly category?: string | null;
  readonly account?: string | null;
  readonly kind?: TransactionKind | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly include_audit?: boolean;
}
