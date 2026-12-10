import type { HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../../core/config/models/app-config';

@Injectable({ providedIn: 'root' })
export class FamilyMembersLookup {
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /** Request for `httpResource<ListMemberLookupResponse>()`. */
  activeMembersRequest(familyId: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/families/${familyId}/members` };
  }
}
