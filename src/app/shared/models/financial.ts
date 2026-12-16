export const ACCOUNT_KINDS = ['credit_card', 'debit_card', 'cash', 'bank_account'] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const CATEGORY_KINDS = ['income', 'expense', 'transfer'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export type TransactionKind =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'cash_withdrawal'
  | 'loan_payment'
  | 'reversal';

/**
 * Wire shape shared by the backend `SignedMoney` and `PositiveMoney` value objects:
 * `amount` is an exact decimal string (never a JS number), `currency` an ISO 4217 code.
 */
interface MoneyWire {
  readonly amount: string;
  readonly currency: string;
}

/**
 * Backend `SignedMoney`: negative, zero and positive amounts are all valid.
 * Used for balances (`opening_balance`, `current_balance`, `closing_balance`) and `fx_spread`.
 */
export type SignedMoneyDto = MoneyWire;

/**
 * Backend `PositiveMoney`: `amount` is strictly greater than zero.
 * Used for transaction legs (`amount`, `destination_amount`) and `credit_limit`.
 */
export type PositiveMoneyDto = MoneyWire;

/**
 * Backend `NonNegativeMoney`: `amount` is zero or greater.
 * Used for loan payment portions, remaining balances and repayment-plan figures.
 */
export type NonNegativeMoneyDto = MoneyWire;

export interface CursorPageResponse<T> {
  readonly items: readonly T[];
  readonly next_cursor: string | null;
  readonly has_more: boolean;
}
