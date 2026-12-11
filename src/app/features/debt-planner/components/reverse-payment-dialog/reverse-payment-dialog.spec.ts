import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { LoanDetailResponse, LoanPaymentResponse } from '../../models/debt-dto';
import { ReversePaymentDialog } from './reverse-payment-dialog';

const API_URL = 'https://api.example.test/dev';
const LOAN_ID = 'bbbbbbbb-0000-4000-8000-000000000001';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const LOAN = {
  id: LOAN_ID,
  name: 'Apartment mortgage',
  current_balance: { amount: '412300.00', currency: 'MDL' },
  next_payment_date: '2027-01-05',
  payment_due_day: 5,
  status: 'active',
} as LoanDetailResponse;

const PAYMENT: LoanPaymentResponse = {
  id: 'p-3',
  loan_id: LOAN_ID,
  paid_date: '2026-12-05',
  purpose: 'installment',
  amount: { amount: '4950.00', currency: 'MDL' },
  principal_portion: { amount: '2015.36', currency: 'MDL' },
  interest_portion: { amount: '2934.64', currency: 'MDL' },
  remaining_balance: { amount: '412300.00', currency: 'MDL' },
  source_account_id: 'cccccccc-0000-4000-8000-000000000001',
  destination_account_id: null,
  source_amount: null,
  recorded_by: 'm-1',
  ledger_status: 'ledgerized',
  linked_transaction_id: 'dddddddd-0000-4000-8000-000000000001',
  reversed_at: null,
  reversed_by: null,
  reversal_transaction_id: null,
  idempotency_key: '0b1c2d3e-0000-4000-8000-000000000003',
  created_at: '2026-12-05T09:00:00Z',
};

describe('ReversePaymentDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ReversePaymentDialog],
      providers: [
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  async function open(
    loan: LoanDetailResponse = LOAN,
    payment: LoanPaymentResponse = PAYMENT,
  ): Promise<{ fixture: ComponentFixture<ReversePaymentDialog>; el: HTMLElement }> {
    const fixture = TestBed.createComponent(ReversePaymentDialog);
    fixture.componentRef.setInput('loan', loan);
    fixture.componentRef.setInput('payment', payment);
    fixture.componentRef.setInput('accountLabel', 'MAIB Debit ·4821');
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the balance and schedule that reversing restores, then reverses', async () => {
    const { fixture, el } = await open();
    const reversed = vi.fn();
    fixture.componentInstance.reversed.subscribe(reversed);
    expect(el.querySelector('[data-testid="reverse-balance-after"]')?.textContent).toContain('414,315.36');
    expect(el.querySelector('[data-testid="reverse-next-date"]')?.textContent).toContain('2026-12-05');

    el.querySelector<HTMLButtonElement>('[data-testid="confirm-reverse"]')!.click();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments/p-3/reverse`);
    expect(req.request.method).toBe('POST');
    req.flush({ ...PAYMENT, reversed_at: '2026-12-10T09:00:00Z' });
    await vi.waitFor(() => expect(reversed).toHaveBeenCalledTimes(1));
  });

  it('keeps the schedule for an extra payment', async () => {
    const { el } = await open(LOAN, { ...PAYMENT, purpose: 'extra' });
    expect(el.querySelector('[data-testid="reverse-next-date"]')?.textContent).toContain(
      `2027-01-05 (${i18n.t('paymentDialog.unchanged')})`,
    );
  });

  it('returns the converted amount of a cross-currency payment to its account (LD-31, LN-56)', async () => {
    const { el } = await open(LOAN, { ...PAYMENT, source_amount: { amount: '258.60', currency: 'EUR' } });
    expect(el.textContent).toContain('+258.60 EUR');
    expect(el.textContent).not.toContain('+4950.00 MDL');
  });

  it('gives a range for a linked card at 0.00 debt, whose card may hold a credit (LN-25)', async () => {
    const card = 'cccccccc-0000-4000-8000-000000000003';
    const atZero = {
      ...LOAN,
      linked_account_id: card,
      current_balance: { amount: '0.00', currency: 'MDL' },
    } as LoanDetailResponse;
    const { el } = await open(atZero, { ...PAYMENT, destination_account_id: card });
    expect(el.querySelector('[data-testid="reverse-balance-after"]')?.textContent).toContain(
      i18n.t('reverseDialog.cardDebtUpTo', { amount: '2015.36', currency: 'MDL' }),
    );

    // With a debt left, the card holds no credit: the debt grows by exactly the payment.
    const withDebt = { ...atZero, current_balance: { amount: '300.00', currency: 'MDL' } };
    const { el: el2 } = await open(withDebt, { ...PAYMENT, destination_account_id: card });
    expect(el2.querySelector('[data-testid="reverse-balance-after"]')?.textContent).toContain(
      '2,315.36',
    );
  });

  it('on 409 PAYMENT_NOT_LATEST shows the message, blocks retry and asks for a reload', async () => {
    const { fixture, el } = await open();
    const stale = vi.fn();
    fixture.componentInstance.stale.subscribe(stale);
    el.querySelector<HTMLButtonElement>('[data-testid="confirm-reverse"]')!.click();
    httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments/p-3/reverse`).flush(
      { type: 'urn:home-harmony:error:payment_not_latest', title: 'Conflict', status: 409, code: 'PAYMENT_NOT_LATEST', detail: 'raw' },
      { status: 409, statusText: 'Conflict' },
    );
    await Promise.resolve();
    await fixture.whenStable();
    expect(stale).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.PAYMENT_NOT_LATEST'),
    );
    expect(el.querySelector<HTMLButtonElement>('[data-testid="confirm-reverse"]')!.disabled).toBe(true);
  });
});
