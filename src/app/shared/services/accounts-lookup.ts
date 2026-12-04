import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/config/models/app-config';
import type { ListAccountLookupResponse } from '../models/account-lookup';

@Injectable({ providedIn: 'root' })
export class AccountsLookup {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  listAccounts(includeDeleted = false): Observable<ListAccountLookupResponse> {
    const params = includeDeleted
      ? new HttpParams().set('include_deleted', 'true')
      : new HttpParams();
    return this.http.get<ListAccountLookupResponse>(`${this.baseUrl}/accounts`, { params });
  }
}
