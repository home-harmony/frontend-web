import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import {
  type BudgetResponse,
  parseBudgetResponse,
  type PutBudgetEnvelopesRequest,
} from '../models/budget-dto';

/**
 * `budget_service` client (api-design.md §2.7). Reads use `HttpResourceRequest` for
 * `httpResource()`, mutations return `Promise<BudgetResponse>` (ADR-0024, ADR-0025).
 */
@Injectable({ providedIn: 'root' })
export class BudgetApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  getRequest(year: number, month: number): HttpResourceRequest {
    return { url: `${this.baseUrl}/budget/${year}/${month}` };
  }

  async createDraft(year: number, month: number): Promise<BudgetResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/budget/${year}/${month}`, null),
    );
    return parseBudgetResponse(raw);
  }

  async replaceEnvelopes(
    year: number,
    month: number,
    request: PutBudgetEnvelopesRequest,
  ): Promise<BudgetResponse> {
    const raw = await firstValueFrom(
      this.http.put<unknown>(`${this.baseUrl}/budget/${year}/${month}/envelopes`, request),
    );
    return parseBudgetResponse(raw);
  }

  async approve(year: number, month: number): Promise<BudgetResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/budget/${year}/${month}/approve`, null),
    );
    return parseBudgetResponse(raw);
  }
}
