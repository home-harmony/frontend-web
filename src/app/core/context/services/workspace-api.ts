import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../../config/models/app-config';
import type { ListUserFamiliesResponse } from '../models/workspace';

@Injectable({ providedIn: 'root' })
export class WorkspaceApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /**
   * `GET /profile/families` is user-scoped: the family-header interceptor never adds `X-Family-Id`.
   * A `Promise`, not an `httpResource` request: route guards await the bootstrap load (ADR-0024).
   */
  listUserFamilies(): Promise<ListUserFamiliesResponse> {
    return firstValueFrom(
      this.http.get<ListUserFamiliesResponse>(`${this.baseUrl}/profile/families`),
    );
  }
}
