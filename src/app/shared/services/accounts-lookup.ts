import type { HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../../core/config/models/app-config';

@Injectable({ providedIn: 'root' })
export class AccountsLookup {
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /** Request for `httpResource(…, { parse: parseListAccountLookupResponse })`. */
  listRequest(includeDeleted = false): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/accounts`,
      params: includeDeleted ? { include_deleted: 'true' } : {},
    };
  }
}
