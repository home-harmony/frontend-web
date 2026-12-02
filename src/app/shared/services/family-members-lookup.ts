import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/config/models/app-config';
import type { ListMemberLookupResponse } from '../models/member-lookup';

@Injectable({ providedIn: 'root' })
export class FamilyMembersLookup {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  listActiveMembers(familyId: string): Observable<ListMemberLookupResponse> {
    return this.http.get<ListMemberLookupResponse>(
      `${this.baseUrl}/families/${familyId}/members`,
    );
  }
}
