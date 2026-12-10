import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { APP_CONFIG } from '../../config/models/app-config';
import type { ListUserFamiliesResponse } from '../models/workspace';

@Injectable({ providedIn: 'root' })
export class WorkspaceApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /** `GET /profile/families` is user-scoped: the family-header interceptor never adds `X-Family-Id`. */
  familiesRequest(): HttpResourceRequest {
    return { url: `${this.baseUrl}/profile/families` };
  }

  listUserFamilies(): Observable<ListUserFamiliesResponse> {
    return this.http.get<ListUserFamiliesResponse>(`${this.baseUrl}/profile/families`);
  }
}
