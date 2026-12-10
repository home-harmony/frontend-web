import { HttpClient, HttpParams, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import type { CursorPageResponse } from '../../../shared/models/financial';
import type {
  AccountResponse,
  AccountSnapshotResponse,
  CreateAccountRequest,
  ListAccountsResponse,
  UpdateAccountRequest,
} from '../models/accounts-dto';

/**
 * Reads are exposed as `HttpResourceRequest` builders for `httpResource()`; writes return a
 * `Promise` (ADR-0024, rules §5).
 */
@Injectable({ providedIn: 'root' })
export class AccountsApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  listRequest(includeDeleted = false): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/accounts`,
      params: includeDeleted ? { include_deleted: 'true' } : {},
    };
  }

  accountRequest(accountId: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/accounts/${accountId}` };
  }

  snapshotsRequest(accountId: string, cursor?: string | null, limit = 24): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/accounts/${accountId}/snapshots`,
      params: cursor ? { limit: String(limit), cursor } : { limit: String(limit) },
    };
  }

  listAccounts(includeDeleted = false): Observable<ListAccountsResponse> {
    const params = includeDeleted
      ? new HttpParams().set('include_deleted', 'true')
      : new HttpParams();
    return this.http.get<ListAccountsResponse>(`${this.baseUrl}/accounts`, { params });
  }

  getAccount(accountId: string): Observable<AccountResponse> {
    return this.http.get<AccountResponse>(`${this.baseUrl}/accounts/${accountId}`);
  }

createAccount(request: CreateAccountRequest): Promise<AccountResponse> {
    return firstValueFrom(this.http.post<AccountResponse>(`${this.baseUrl}/accounts`, request));
  }

updateAccount(accountId: string, request: UpdateAccountRequest): Promise<AccountResponse> {
    return firstValueFrom(
      this.http.put<AccountResponse>(`${this.baseUrl}/accounts/${accountId}`, request),
    );
  }

deleteAccount(accountId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/accounts/${accountId}`));
  }

  listSnapshots(
    accountId: string,
    cursor?: string | null,
    limit = 24,
  ): Observable<CursorPageResponse<AccountSnapshotResponse>> {
    let params = new HttpParams().set('limit', String(limit));
    if (cursor) {
      params = params.set('cursor', cursor);
    }
    return this.http.get<CursorPageResponse<AccountSnapshotResponse>>(
      `${this.baseUrl}/accounts/${accountId}/snapshots`,
      { params },
    );
  }
}
