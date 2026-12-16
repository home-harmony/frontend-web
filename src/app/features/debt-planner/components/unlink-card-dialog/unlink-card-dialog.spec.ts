import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { LoanResponse } from '../../models/debt-dto';
import { UnlinkCardDialog } from './unlink-card-dialog';

const API_URL = 'https://api.example.test/dev';
const LOAN_ID = 'bbbbbbbb-0000-4000-8000-000000000001';
const CARD = 'cccccccc-0000-4000-8000-000000000003';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const LOAN: LoanResponse = {
  id: LOAN_ID,
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Visa Gold debt',
  lender: null,
  loan_kind_id: 'aaaaaaaa-0000-4000-8000-000000000009',
  loan_kind_name: 'Credit Card',
  principal: { amount: '30000.00', currency: 'MDL' },
  current_balance: { amount: '1840.25', currency: 'MDL' },
  annual_interest_rate_percent: '0',
  monthly_payment: { amount: '1500.00', currency: 'MDL' },
  next_payment_date: '2027-01-05',
  payment_due_day: 5,
  opened_date: '2024-03-05',
  expected_payoff_date: null,
  status: 'active',
  linked_account_id: CARD,
  balance_source: 'linked_account',
  linked_insurance_count: 0,
  created_at: '2024-03-05T00:00:00Z',
  deleted_at: null,
};

describe('UnlinkCardDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [UnlinkCardDialog],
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
    count: number | null,
  ): Promise<{ fixture: ComponentFixture<UnlinkCardDialog>; el: HTMLElement }> {
    const fixture = TestBed.createComponent(UnlinkCardDialog);
    fixture.componentRef.setInput('loan', LOAN);
    fixture.componentRef.setInput('cardLabel', 'Visa Gold ·4410');
    fixture.componentRef.setInput('linkedPaymentCount', count);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('states the kept balance and the payments that become irreversible, then unlinks', async () => {
    const { fixture, el } = await open(3);
    const unlinked = vi.fn();
    fixture.componentInstance.unlinked.subscribe(unlinked);
    expect(el.querySelector('[data-testid="unlink-balance"]')?.textContent).toContain('1,840.25');
    expect(el.querySelector('[data-testid="unlink-payment-count"]')?.textContent).toContain('3');

    el.querySelector<HTMLButtonElement>('[data-testid="confirm-unlink"]')!.click();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/unlink`);
    expect(req.request.method).toBe('POST');
    req.flush({ ...LOAN, linked_account_id: null, balance_source: 'manual' });
    await vi.waitFor(() => expect(unlinked).toHaveBeenCalledTimes(1));
    expect(unlinked.mock.calls[0][0].linked_account_id).toBeNull();
  });

  it('hides the payment count while the history is not fully loaded', async () => {
    const { el } = await open(null);
    expect(el.querySelector('[data-testid="unlink-payment-count"]')).toBeNull();
  });

  it('blocks and reports stale when the loan is no longer linked (409)', async () => {
    const { fixture, el } = await open(1);
    const stale = vi.fn();
    fixture.componentInstance.stale.subscribe(stale);
    el.querySelector<HTMLButtonElement>('[data-testid="confirm-unlink"]')!.click();
    httpTesting
      .expectOne(`${API_URL}/loans/${LOAN_ID}/unlink`)
      .flush(
        {
          type: 'urn:home-harmony:error:loan_not_linked',
          title: 'Conflict',
          status: 409,
          code: 'LOAN_NOT_LINKED',
          detail: 'raw',
        },
        { status: 409, statusText: 'Conflict' },
      );
    await vi.waitFor(() => expect(stale).toHaveBeenCalledTimes(1));
    await fixture.whenStable();
    expect(el.textContent).toContain(i18n.t('errors.LOAN_NOT_LINKED'));
    expect(el.textContent).not.toContain('raw');
    expect(el.querySelector<HTMLButtonElement>('[data-testid="confirm-unlink"]')!.disabled).toBe(
      true,
    );
  });
});
