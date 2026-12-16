import type { HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../../core/config/models/app-config';

@Injectable({ providedIn: 'root' })
export class LoansLookup {
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /** Request for `httpResource(…, { parse: parseListLoanLookupResponse })`. */
  listRequest(includeDeleted = false): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/loans`,
      params: includeDeleted ? { include_deleted: 'true' } : {},
    };
  }
}
