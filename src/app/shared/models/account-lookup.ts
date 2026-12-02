import type { AccountKind } from './financial';

export interface AccountLookupItem {
  readonly id: string;
  readonly owner_member_id: string;
  readonly name: string;
  readonly kind: AccountKind;
  readonly currency: string;
  readonly last_four: string | null;
  readonly color: string | null;
  readonly deleted_at: string | null;
}

export interface ListAccountLookupResponse {
  readonly items: readonly AccountLookupItem[];
}
