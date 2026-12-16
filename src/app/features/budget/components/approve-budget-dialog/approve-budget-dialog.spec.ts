import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { BudgetResponse } from '../../models/budget-dto';
import { ApproveBudgetDialog } from './approve-budget-dialog';

const API_URL = 'https://api.example.test/dev';

const DRAFT_BUDGET: BudgetResponse = {
  id: 'b-1',
  family_id: '11111111-1111-4111-8111-111111111111',
  year_month: '2026-12',
  status: 'draft',
  total_income_expected: { amount: '25000.00', currency: 'MDL' },
  envelopes: [],
  loan_payments: { amount: { amount: '3500.00', currency: 'MDL' }, spent: { amount: '0.00', currency: 'MDL' } },
  total_committed: { amount: '5000.00', currency: 'MDL' },
  total_discretionary_limit: { amount: '8000.00', currency: 'MDL' },
  total_spent: { amount: '1200.00', currency: 'MDL' },
  spent_incomplete: false,
  missing_pairs: [],
  true_disposable_surplus: { amount: '12000.00', currency: 'MDL' },
  surplus_missing_pairs: [],
  created_at: '2026-12-01T00:00:00Z',
  created_by: 'm-1',
  approved_at: null,
  approved_by: null,
};

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('ApproveBudgetDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ApproveBudgetDialog],
      providers: [
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor, problemDetailsInterceptor])),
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

  it('posts POST /budget/{year}/{month}/approve and emits approved budget', async () => {
    const fixture = TestBed.createComponent(ApproveBudgetDialog);
    fixture.componentRef.setInput('year', 2026);
    fixture.componentRef.setInput('month', 12);
    fixture.componentRef.setInput('budget', DRAFT_BUDGET);
    await fixture.whenStable();

    const approvedList: BudgetResponse[] = [];
    fixture.componentInstance.approved.subscribe((v) => approvedList.push(v));

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-testid="confirm-approve-budget"]')!
      .click();
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/budget/2026/12/approve`);
    expect(req.request.method).toBe('POST');
    req.flush({ ...DRAFT_BUDGET, status: 'active', approved_at: '2026-12-16T10:00:00Z' });
    await fixture.whenStable();
    expect(approvedList.length).toBe(1);
    expect(approvedList[0].status).toBe('active');
  });

  it('localizes 409 BUDGET_ALREADY_ACTIVE without leaking raw detail', async () => {
    const fixture = TestBed.createComponent(ApproveBudgetDialog);
    fixture.componentRef.setInput('year', 2026);
    fixture.componentRef.setInput('month', 12);
    fixture.componentRef.setInput('budget', DRAFT_BUDGET);
    await fixture.whenStable();
    const secret = 'internal db state leak';

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-testid="confirm-approve-budget"]')!
      .click();
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/budget/2026/12/approve`);
    req.flush(
      {
        type: 'urn:home-harmony:error:budget_already_active',
        title: 'Conflict',
        status: 409,
        detail: secret,
        code: 'BUDGET_ALREADY_ACTIVE',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(i18n.t('errors.BUDGET_ALREADY_ACTIVE'));
    expect(alert?.textContent).not.toContain(secret);
  });
});
