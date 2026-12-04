export type AccountKind = 'credit_card' | 'debit_card' | 'cash' | 'bank_account';

export type CategoryKind = 'income' | 'expense' | 'transfer';

export type TransactionKind =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'cash_withdrawal'
  | 'loan_payment'
  | 'reversal';

export interface MoneyDto {
  readonly amount: string;
  readonly currency: string;
}

export interface CursorPageResponse<T> {
  readonly items: readonly T[];
  readonly next_cursor: string | null;
  readonly has_more: boolean;
}
