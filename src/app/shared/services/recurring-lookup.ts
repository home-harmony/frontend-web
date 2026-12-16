import type { HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../../core/config/models/app-config';

@Injectable({ providedIn: 'root' })
export class RecurringLookup {
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /** Request for `httpResource(…, { parse: parseListRecurringLookupResponse })`. */
  listForLoanRequest(loanId: string, includeInactive = false): HttpResourceRequest {
    const params: Record<string, string> = { linked_loan_id: loanId };
    if (includeInactive) {
      params['include_inactive'] = 'true';
    }
    return { url: `${this.baseUrl}/recurring`, params };
  }
}
