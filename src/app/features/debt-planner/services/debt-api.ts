import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import type { CursorPageResponse } from '../../../shared/models/financial';
import type {
  GenerateRepaymentPlanRequest,
  LoanKindRequest,
  LoanKindResponse,
  LoanPaymentResponse,
  LoanResponse,
  RecordLoanPaymentRequest,
  RegisterLoanRequest,
  RepaymentPlanResponse,
  UpdateLoanRequest,
} from '../models/debt-dto';

const PAYMENTS_PAGE_LIMIT = 25;

/**
 * `debt_planner_service` client. Reads are `HttpResourceRequest` builders for `httpResource()`;
 * writes return a `Promise` (ADR-0024, rules §5).
 */
@Injectable({ providedIn: 'root' })
export class DebtApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  // ─── Reads ─────────────────────────────────────────────────────────────────

  loanKindsRequest(includeDeleted = false): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/loan-kinds`,
      params: includeDeleted ? { include_deleted: 'true' } : {},
    };
  }

  loansRequest(includeDeleted = false): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/loans`,
      params: includeDeleted ? { include_deleted: 'true' } : {},
    };
  }

  /** Answers `LoanDetailResponse` (loan + `suggested_next_payment`). */
  loanRequest(loanId: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/loans/${loanId}` };
  }

  paymentsRequest(loanId: string, limit = PAYMENTS_PAGE_LIMIT): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/loans/${loanId}/payments`,
      params: { limit: String(limit) },
    };
  }

  /** "Load more" read; the first page is an `httpResource` over `paymentsRequest()`. */
  listPayments(
    loanId: string,
    cursor: string,
    limit = PAYMENTS_PAGE_LIMIT,
  ): Promise<CursorPageResponse<LoanPaymentResponse>> {
    return firstValueFrom(
      this.http.get<CursorPageResponse<LoanPaymentResponse>>(
        `${this.baseUrl}/loans/${loanId}/payments`,
        { params: { limit: String(limit), cursor } },
      ),
    );
  }

  /** Computing a plan is a read on the server, but it is a `POST` with a body (one call per strategy). */
  generatePlan(request: GenerateRepaymentPlanRequest): Promise<RepaymentPlanResponse> {
    return firstValueFrom(
      this.http.post<RepaymentPlanResponse>(
        `${this.baseUrl}/loans/repayment-plan/generate`,
        request,
      ),
    );
  }

  // ─── Loan kinds ────────────────────────────────────────────────────────────

  createLoanKind(request: LoanKindRequest): Promise<LoanKindResponse> {
    return firstValueFrom(this.http.post<LoanKindResponse>(`${this.baseUrl}/loan-kinds`, request));
  }

  renameLoanKind(kindId: string, request: LoanKindRequest): Promise<LoanKindResponse> {
    return firstValueFrom(
      this.http.put<LoanKindResponse>(`${this.baseUrl}/loan-kinds/${kindId}`, request),
    );
  }

  deleteLoanKind(kindId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/loan-kinds/${kindId}`));
  }

  // ─── Loans ─────────────────────────────────────────────────────────────────

  registerLoan(request: RegisterLoanRequest): Promise<LoanResponse> {
    return firstValueFrom(this.http.post<LoanResponse>(`${this.baseUrl}/loans`, request));
  }

  updateLoan(loanId: string, request: UpdateLoanRequest): Promise<LoanResponse> {
    return firstValueFrom(this.http.put<LoanResponse>(`${this.baseUrl}/loans/${loanId}`, request));
  }

  deleteLoan(loanId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/loans/${loanId}`));
  }

  // ─── Payments ──────────────────────────────────────────────────────────────

  /** `201` on first write, `200` on an idempotent replay; both answer the payment. */
  recordPayment(loanId: string, request: RecordLoanPaymentRequest): Promise<LoanPaymentResponse> {
    return firstValueFrom(
      this.http.post<LoanPaymentResponse>(`${this.baseUrl}/loans/${loanId}/payments`, request),
    );
  }

  /** Only the latest non-reversed payment can be reversed (`409 PAYMENT_NOT_LATEST`). */
  reversePayment(loanId: string, paymentId: string): Promise<LoanPaymentResponse> {
    return firstValueFrom(
      this.http.post<LoanPaymentResponse>(
        `${this.baseUrl}/loans/${loanId}/payments/${paymentId}/reverse`,
        null,
      ),
    );
  }
}
