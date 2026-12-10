import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import type {
  AcceptInviteRequest,
  ChangeMemberRoleRequest,
  CreateFamilyRequest,
  CreateFamilyResponse,
  CreateInviteRequest,
  FamilyResponse,
  InviteResponse,
  ListMembersResponse,
  MemberResponse,
  UpdateFamilyRequest,
} from '../models/family-dto';

/**
 * Reads are exposed as `HttpResourceRequest` builders for `httpResource()`; writes return a
 * `Promise` (ADR-0024, rules §5).
 */
@Injectable({ providedIn: 'root' })
export class FamilyApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  familyRequest(familyId: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/families/${familyId}` };
  }

  membersRequest(familyId: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/families/${familyId}/members` };
  }

createFamily(request: CreateFamilyRequest): Promise<CreateFamilyResponse> {
    return firstValueFrom(
      this.http.post<CreateFamilyResponse>(`${this.baseUrl}/families`, request),
    );
  }

  getFamily(familyId: string): Observable<FamilyResponse> {
    return this.http.get<FamilyResponse>(`${this.baseUrl}/families/${familyId}`);
  }

updateFamily(familyId: string, request: UpdateFamilyRequest): Promise<FamilyResponse> {
    return firstValueFrom(
      this.http.put<FamilyResponse>(`${this.baseUrl}/families/${familyId}`, request),
    );
  }

createInvite(familyId: string, request: CreateInviteRequest): Promise<InviteResponse> {
    return firstValueFrom(
      this.http.post<InviteResponse>(`${this.baseUrl}/families/${familyId}/invites`, request),
    );
  }

acceptInvite(familyId: string, request: AcceptInviteRequest): Promise<MemberResponse> {
    return firstValueFrom(
      this.http.post<MemberResponse>(`${this.baseUrl}/families/${familyId}/members`, request),
    );
  }

  listMembers(familyId: string): Observable<ListMembersResponse> {
    return this.http.get<ListMembersResponse>(`${this.baseUrl}/families/${familyId}/members`);
  }

changeMemberRole(
    familyId: string,
    memberId: string,
    request: ChangeMemberRoleRequest,
  ): Promise<MemberResponse> {
    return firstValueFrom(
      this.http.patch<MemberResponse>(
        `${this.baseUrl}/families/${familyId}/members/${memberId}/role`,
        request,
      ),
    );
  }

removeMember(familyId: string, memberId: string): Promise<void> {
    return firstValueFrom(
      this.http.delete<void>(`${this.baseUrl}/families/${familyId}/members/${memberId}`),
    );
  }
}
