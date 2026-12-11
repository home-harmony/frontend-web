import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import {
  type GenerateRepaymentPlanRequest,
  type LoanKindRequest,
  type LoanKindResponse,
  type LinkLoanRequest,
  type LoanPaymentPage,
  type LoanPaymentResponse,
  type LoanResponse,
  parseLoanKindResponse,
  parseLoanPaymentPage,
  parseLoanPaymentResponse,
  parseLoanResponse,
  parseStoredRepaymentPlanResponse,
  type RecordLoanPaymentRequest,
  type RegisterLoanRequest,
  type RepaymentStrategy,
  type StoredRepaymentPlanResponse,
  type UpdateLoanRequest,
} from '../models/debt-dto';

const PAYMENTS_PAGE_LIMIT = 25;

/**
 * `debt_planner_service` client. Reads are `HttpResourceRequest` builders for `httpResource()`, which
 * the pages pair with the `parse*` functions of `debt-dto.ts`; writes return a `Promise` of the
 * parsed response (ADR-0024, ADR-0025 rule 17, rules §5–§6).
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
  async listPayments(
    loanId: string,
    cursor: string,
    limit = PAYMENTS_PAGE_LIMIT,
  ): Promise<LoanPaymentPage> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.baseUrl}/loans/${loanId}/payments`, {
        params: { limit: String(limit), cursor },
      }),
    );
    return parseLoanPaymentPage(raw);
  }

  /**
   * Official rate for a cross-currency payment (`GET /exchange-rates`, served by `ledger_service`
   * behind the same API): `1 quote = rate base` on `date`, or `422 EXCHANGE_RATE_UNAVAILABLE`.
   */
  exchangeRateRequest(base: string, quote: string, date: string): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/exchange-rates`,
      params: { base_currency: base, quote_currency: quote, date },
    };
  }

  /** Newest saved plan for one strategy, with `is_stale` (`LN-54`); none saved → `404 PLAN_NOT_FOUND`. */
  storedPlanRequest(strategy: RepaymentStrategy): HttpResourceRequest {
    return { url: `${this.baseUrl}/loans/repayment-plan`, params: { strategy } };
  }

  /** Computes one strategy and saves it (`LN-52`); a read right, but a `POST` with a body. */
  async generatePlan(request: GenerateRepaymentPlanRequest): Promise<StoredRepaymentPlanResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/loans/repayment-plan/generate`, request),
    );
    return parseStoredRepaymentPlanResponse(raw);
  }

  // ─── Loan kinds ────────────────────────────────────────────────────────────

  async createLoanKind(request: LoanKindRequest): Promise<LoanKindResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/loan-kinds`, request),
    );
    return parseLoanKindResponse(raw);
  }

  async renameLoanKind(kindId: string, request: LoanKindRequest): Promise<LoanKindResponse> {
    const raw = await firstValueFrom(
      this.http.put<unknown>(`${this.baseUrl}/loan-kinds/${kindId}`, request),
    );
    return parseLoanKindResponse(raw);
  }

  deleteLoanKind(kindId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/loan-kinds/${kindId}`));
  }

  // ─── Loans ─────────────────────────────────────────────────────────────────

  async registerLoan(request: RegisterLoanRequest): Promise<LoanResponse> {
    const raw = await firstValueFrom(this.http.post<unknown>(`${this.baseUrl}/loans`, request));
    return parseLoanResponse(raw);
  }

  async updateLoan(loanId: string, request: UpdateLoanRequest): Promise<LoanResponse> {
    const raw = await firstValueFrom(
      this.http.put<unknown>(`${this.baseUrl}/loans/${loanId}`, request),
    );
    return parseLoanResponse(raw);
  }

  deleteLoan(loanId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/loans/${loanId}`));
  }

  /** Links a `credit_card` loan to a card account; the balance is then derived (`LN-22`, `LN-25`). */
  async linkLoan(loanId: string, request: LinkLoanRequest): Promise<LoanResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/loans/${loanId}/link`, request),
    );
    return parseLoanResponse(raw);
  }

  /** Freezes the balance at the derived value and drops the link (`LN-27`). */
  async unlinkLoan(loanId: string): Promise<LoanResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/loans/${loanId}/unlink`, null),
    );
    return parseLoanResponse(raw);
  }

  // ─── Payments ──────────────────────────────────────────────────────────────

  /** `201` on first write, `200` on an idempotent replay; both answer the payment. */
  async recordPayment(
    loanId: string,
    request: RecordLoanPaymentRequest,
  ): Promise<LoanPaymentResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/loans/${loanId}/payments`, request),
    );
    return parseLoanPaymentResponse(raw);
  }

  /** Only the latest non-reversed payment can be reversed (`409 PAYMENT_NOT_LATEST`). */
  async reversePayment(loanId: string, paymentId: string): Promise<LoanPaymentResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(
        `${this.baseUrl}/loans/${loanId}/payments/${paymentId}/reverse`,
        null,
      ),
    );
    return parseLoanPaymentResponse(raw);
  }
}
