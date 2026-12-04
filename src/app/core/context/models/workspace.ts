import type { Permission, Role } from './rbac';

export interface FamilySummaryDto {
  readonly id: string;
  readonly name: string;
  readonly home_currency: string;
}

export interface MemberSummaryDto {
  readonly member_id: string;
  readonly role: Role;
  readonly permissions: readonly Permission[];
  readonly display_name: string;
}

export interface UserFamilySummaryDto {
  readonly family: FamilySummaryDto;
  readonly membership: MemberSummaryDto;
}

export interface ListUserFamiliesResponse {
  readonly items: readonly UserFamilySummaryDto[];
}
