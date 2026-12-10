import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import type { CategoryKind, CursorPageResponse } from '../../../shared/models/financial';
import type {
  AmendTransactionRequest,
  AmendTransactionResponse,
  CategoryResponse,
  CreateCategoryRequest,
  CreateTransactionRequest,
  ListCategoriesResponse,
  ListTransactionsParams,
  TransactionListItem,
  TransactionResponse,
  UpdateCategoryRequest,
} from '../models/ledger-dto';

/**
 * Reads are exposed as `HttpResourceRequest` builders for `httpResource()`; writes return a
 * `Promise` (ADR-0024, rules §5).
 */
@Injectable({ providedIn: 'root' })
export class LedgerApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  categoriesRequest(kind?: CategoryKind | null): HttpResourceRequest {
    return { url: `${this.baseUrl}/categories`, params: kind ? { kind } : {} };
  }

  transactionsRequest(query: ListTransactionsParams = {}): HttpResourceRequest {
    return { url: `${this.baseUrl}/transactions`, params: transactionQueryParams(query) };
  }

  listCategories(kind?: CategoryKind | null): Observable<ListCategoriesResponse> {
    return this.http.get<ListCategoriesResponse>(`${this.baseUrl}/categories`, {
      params: kind ? { kind } : {},
    });
  }

createCategory(request: CreateCategoryRequest): Promise<CategoryResponse> {
    return firstValueFrom(this.http.post<CategoryResponse>(`${this.baseUrl}/categories`, request));
  }

updateCategory(
    categoryId: string,
    request: UpdateCategoryRequest,
  ): Promise<CategoryResponse> {
    return firstValueFrom(
      this.http.put<CategoryResponse>(`${this.baseUrl}/categories/${categoryId}`, request),
    );
  }

deleteCategory(categoryId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/categories/${categoryId}`));
  }

  listTransactions(
    query: ListTransactionsParams = {},
  ): Observable<CursorPageResponse<TransactionListItem>> {
    return this.http.get<CursorPageResponse<TransactionListItem>>(
      `${this.baseUrl}/transactions`,
      { params: transactionQueryParams(query) },
    );
  }

recordTransaction(request: CreateTransactionRequest): Promise<TransactionResponse> {
    return firstValueFrom(
      this.http.post<TransactionResponse>(`${this.baseUrl}/transactions`, request),
    );
  }

amendTransaction(
    transactionId: string,
    request: AmendTransactionRequest,
  ): Promise<AmendTransactionResponse> {
    return firstValueFrom(
      this.http.post<AmendTransactionResponse>(
        `${this.baseUrl}/transactions/${transactionId}/amend`,
        request,
      ),
    );
  }

deleteTransaction(transactionId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/transactions/${transactionId}`));
  }
}

/** Query string for `GET /transactions`; empty filters are omitted. */
function transactionQueryParams(query: ListTransactionsParams): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.cursor) {
    params['cursor'] = query.cursor;
  }
  if (query.limit) {
    params['limit'] = String(query.limit);
  }
  if (query.category) {
    params['category'] = query.category;
  }
  if (query.account) {
    params['account'] = query.account;
  }
  if (query.kind) {
    params['kind'] = query.kind;
  }
  if (query.from) {
    params['from'] = query.from;
  }
  if (query.to) {
    params['to'] = query.to;
  }
  if (query.include_audit) {
    params['include_audit'] = 'true';
  }
  return params;
}
