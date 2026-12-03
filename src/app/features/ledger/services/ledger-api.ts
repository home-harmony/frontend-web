import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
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

@Injectable({ providedIn: 'root' })
export class LedgerApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  listCategories(kind?: CategoryKind | null): Observable<ListCategoriesResponse> {
    let params = new HttpParams();
    if (kind) {
      params = params.set('kind', kind);
    }
    return this.http.get<ListCategoriesResponse>(`${this.baseUrl}/categories`, { params });
  }

  createCategory(request: CreateCategoryRequest): Observable<CategoryResponse> {
    return this.http.post<CategoryResponse>(`${this.baseUrl}/categories`, request);
  }

  updateCategory(categoryId: string, request: UpdateCategoryRequest): Observable<CategoryResponse> {
    return this.http.put<CategoryResponse>(`${this.baseUrl}/categories/${categoryId}`, request);
  }

  deleteCategory(categoryId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/categories/${categoryId}`);
  }

  listTransactions(
    query: ListTransactionsParams = {},
  ): Observable<CursorPageResponse<TransactionListItem>> {
    let params = new HttpParams();
    if (query.cursor) {
      params = params.set('cursor', query.cursor);
    }
    if (query.limit) {
      params = params.set('limit', String(query.limit));
    }
    if (query.category) {
      params = params.set('category', query.category);
    }
    if (query.account) {
      params = params.set('account', query.account);
    }
    if (query.kind) {
      params = params.set('kind', query.kind);
    }
    if (query.from) {
      params = params.set('from', query.from);
    }
    if (query.to) {
      params = params.set('to', query.to);
    }
    if (query.include_audit) {
      params = params.set('include_audit', 'true');
    }
    return this.http.get<CursorPageResponse<TransactionListItem>>(
      `${this.baseUrl}/transactions`,
      { params },
    );
  }

  recordTransaction(request: CreateTransactionRequest): Observable<TransactionResponse> {
    return this.http.post<TransactionResponse>(`${this.baseUrl}/transactions`, request);
  }

  amendTransaction(
    transactionId: string,
    request: AmendTransactionRequest,
  ): Observable<AmendTransactionResponse> {
    return this.http.post<AmendTransactionResponse>(
      `${this.baseUrl}/transactions/${transactionId}/amend`,
      request,
    );
  }

  deleteTransaction(transactionId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/transactions/${transactionId}`);
  }
}
