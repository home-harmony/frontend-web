import type { Role } from '../../core/context/models/rbac';

export interface MemberLookupItem {
  readonly id: string;
  readonly display_name: string;
  readonly role: Role;
}

export interface ListMemberLookupResponse {
  readonly items: readonly MemberLookupItem[];
}
