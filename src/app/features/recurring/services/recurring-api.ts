import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import {
  type CreateRecurringPaymentRequest,
  parseRecurringPaymentRecordPage,
  parseRecurringPaymentRecordResponse,
  parseRecurringPaymentResponse,
  type RecordRecurringPaymentRequest,
  type RecurringPaymentRecordPage,
  type RecurringPaymentRecordResponse,
  type RecurringPaymentResponse,
  type UpdateRecurringPaymentRequest,
} from '../models/recurring-dto';

const RECORDS_PAGE_LIMIT = 25;

export interface ListRecurringOptions {
  readonly includeInactive?: boolean;
  readonly linkedLoanId?: string;
}

/**
 * `recurring_service` client (api-design.md §2.6). Reads are `HttpResourceRequest` builders for
 * `httpResource()`, writes return `Promise` of parsed responses (ADR-0024, ADR-0025).
 */
@Injectable({ providedIn: 'root' })
export class RecurringApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  // ─── Reads ─────────────────────────────────────────────────────────────────

  listRequest(options: ListRecurringOptions = {}): HttpResourceRequest {
    const params: Record<string, string> = {};
    if (options.includeInactive) {
      params['include_inactive'] = 'true';
    }
    if (options.linkedLoanId) {
      params['linked_loan_id'] = options.linkedLoanId;
    }
    return { url: `${this.baseUrl}/recurring`, params };
  }

  getRequest(id: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/recurring/${id}` };
  }

  recordsRequest(id: string, limit = RECORDS_PAGE_LIMIT): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/recurring/${id}/records`,
      params: { limit: String(limit) },
    };
  }

  async listRecordsPage(
    id: string,
    cursor: string,
    limit = RECORDS_PAGE_LIMIT,
  ): Promise<RecurringPaymentRecordPage> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.baseUrl}/recurring/${id}/records`, {
        params: { limit: String(limit), cursor },
      }),
    );
    return parseRecurringPaymentRecordPage(raw);
  }

  // ─── Mutations ─────────────────────────────────────────────────────────────

  async create(request: CreateRecurringPaymentRequest): Promise<RecurringPaymentResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/recurring`, request),
    );
    return parseRecurringPaymentResponse(raw);
  }

  async update(
    id: string,
    request: UpdateRecurringPaymentRequest,
  ): Promise<RecurringPaymentResponse> {
    const raw = await firstValueFrom(
      this.http.put<unknown>(`${this.baseUrl}/recurring/${id}`, request),
    );
    return parseRecurringPaymentResponse(raw);
  }

  delete(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/recurring/${id}`));
  }

  async recordPayment(
    id: string,
    request: RecordRecurringPaymentRequest,
  ): Promise<RecurringPaymentRecordResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/recurring/${id}/records`, request),
    );
    return parseRecurringPaymentRecordResponse(raw);
  }

  async reverseRecord(
    id: string,
    recordId: string,
  ): Promise<RecurringPaymentRecordResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/recurring/${id}/records/${recordId}/reverse`, null),
    );
    return parseRecurringPaymentRecordResponse(raw);
  }
}
