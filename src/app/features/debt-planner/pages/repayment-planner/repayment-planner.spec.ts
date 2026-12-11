import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { LoanResponse, RepaymentPlanResponse, RepaymentStrategy } from '../../models/debt-dto';
import { RepaymentPlanner } from './repayment-planner';

const API_URL = 'https://api.example.test/dev';
const FAMILY_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_URL = `${API_URL}/loans/repayment-plan/generate`;

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const m = (amount: string) => ({ amount, currency: 'MDL' });

function loan(id: string, name: string, rate: string, balance: string, extra: Partial<LoanResponse> = {}): LoanResponse {
  return {
    id,
    family_id: FAMILY_ID,
    name,
    lender: null,
    loan_kind_id: 'kind-1',
    loan_kind_name: 'Consumer',
    principal: m(balance),
    current_balance: m(balance),
    annual_interest_rate_percent: rate,
    monthly_payment: m('100.00'),
    next_payment_date: '2027-01-05',
    payment_due_day: 5,
    opened_date: '2025-01-05',
    expected_payoff_date: null,
    status: 'active',
    linked_account_id: null,
    balance_source: 'manual',
    created_at: '2025-01-05T00:00:00Z',
    deleted_at: null,
    ...extra,
  };
}

const LOANS: readonly LoanResponse[] = [
  loan('card', 'Credit card', '24', '1000.00'),
  loan('car', 'Car loan', '11.9', '5000.00'),
  loan('old', 'Old car loan', '9', '0.00', { status: 'paid_off' }),
];

function plan(strategy: RepaymentStrategy, interest: string, saved: string): RepaymentPlanResponse {
  const cardFirst = strategy === 'avalanche';
  return {
    strategy,
    plan_currency: 'MDL',
    summary: { months: 14, total_interest: m(interest), payoff_month: '2028-02' },
    baseline: { months: 30, total_interest: m('900.55'), payoff_month: '2029-06' },
    interest_saved: m(saved),
    months_saved: 16,
    loan_summaries: [
      {
        loan_id: 'car',
        payoff_month: '2028-02',
        payoff_month_index: 13,
        total_interest: m('400.00'),
        total_paid: m('5400.00'),
        remaining_balance: m('0.00'),
        has_negative_amortization: false,
      },
      {
        loan_id: 'card',
        payoff_month: cardFirst ? '2027-03' : null,
        payoff_month_index: cardFirst ? 2 : null,
        total_interest: m('41.10'),
        total_paid: m('1041.10'),
        remaining_balance: m(cardFirst ? '0.00' : '12.00'),
        has_negative_amortization: !cardFirst,
      },
    ],
    projections: [
      {
        month_index: 0,
        year_month: '2026-12',
        loans: [],
        total_payment: m('3200.00'),
        total_interest: m('70.12'),
        total_remaining_balance: m('2870.12'),
      },
      {
        month_index: 1,
        year_month: '2027-01',
        loans: [
          {
            loan_id: 'card',
            starting_balance: m('10.00'),
            interest: m('0.20'),
            principal: m('10.00'),
            payment: m('10.20'),
            ending_balance: m('0.00'),
          },
        ],
        total_payment: m('3200.00'),
        total_interest: m('30.00'),
        total_remaining_balance: m('0.00'),
      },
    ],
    excluded_loans: [{ loan_id: 'old', status: 'paid_off' }],
  };
}

describe('RepaymentPlanner', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [RepaymentPlanner],
      providers: [
        provideRouter([]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor, problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    store = TestBed.inject(WorkspaceStore);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  async function seed(role: Role, permissions: readonly Permission[] = []): Promise<void> {
    const p = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_ID, name: 'Astafiev Household', home_currency: 'MDL' },
          membership: { member_id: 'm-1', role, permissions, display_name: 'Current' },
        },
      ],
    });
    await p;
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
    }
  }

  async function open(): Promise<{ fixture: ComponentFixture<RepaymentPlanner>; el: HTMLElement }> {
    const fixture = TestBed.createComponent(RepaymentPlanner);
    TestBed.tick();
    await settle();
    httpTesting.expectOne(`${API_URL}/loans?include_deleted=true`).flush({ items: LOANS });
    await settle();
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function calculate(fixture: ComponentFixture<RepaymentPlanner>, budget: string): Promise<void> {
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#planner-budget-input')!;
    input.value = budget;
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('[data-testid="planner-form"]')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  it('calls generate once per strategy and shows the server amounts unchanged', async () => {
    await seed('guest', ['view_loans']);
    const { fixture, el } = await open();
    expect(el.querySelector('[data-testid="planner-idle"]')).not.toBeNull();

    await calculate(fixture, '3000.00');
    const requests = httpTesting.match(PLAN_URL);
    expect(requests.map((req) => req.request.body)).toEqual([
      { strategy: 'avalanche', extra_budget: { amount: '3000.00', currency: 'MDL' } },
      { strategy: 'snowball', extra_budget: { amount: '3000.00', currency: 'MDL' } },
    ]);
    expect(requests[0].request.headers.get('X-Family-Id')).toBe(FAMILY_ID);
    requests[0].flush(plan('avalanche', '120.40', '780.15'));
    requests[1].flush(plan('snowball', '130.45', '770.10'));
    await settle();
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="baseline-interest"]')?.textContent?.trim()).toBe('900.55');
    expect(el.querySelector('[data-testid="interest-saved-avalanche"]')?.textContent?.trim()).toBe('780.15');
    expect(el.querySelector('[data-testid="interest-saved-snowball"]')?.textContent?.trim()).toBe('770.10');
    expect(el.querySelector('[data-testid="planner-verdict"]')?.textContent).toContain('Avalanche costs 10.05 MDL');

    // Payoff order follows payoff month; excluded loans are listed by name.
    const order = [...el.querySelectorAll('[data-loan-id]')].map((row) => row.getAttribute('data-loan-id'));
    expect(order).toEqual(['card', 'car']);
    expect(el.querySelector('[data-testid="planner-excluded"]')?.textContent).toContain('Old car loan');

    // Year rows: the first year starts open.
    expect(el.querySelector('[data-month="2026-12"]')).not.toBeNull();
    expect(el.querySelector('[data-month="2027-01"]')).toBeNull();
    expect(el.querySelector('[data-year="2027"]')?.textContent).toContain('Credit card');
    el.querySelector<HTMLButtonElement>('[data-year="2027"] button')!.click();
    await fixture.whenStable();
    expect(el.querySelector('[data-month="2027-01"]')?.textContent).toContain('3200.00');
  });

  it('shows a loan open after 600 months and its warning when switching to Snowball', async () => {
    await seed('owner');
    const { fixture, el } = await open();
    await calculate(fixture, '0');
    const [avalanche, snowball] = httpTesting.match(PLAN_URL);
    avalanche.flush(plan('avalanche', '120.40', '780.15'));
    snowball.flush(plan('snowball', '130.45', '770.10'));
    await settle();
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="negative-amortization"]')).toBeNull();

    el.querySelector<HTMLButtonElement>('[data-strategy="snowball"]')!.click();
    await fixture.whenStable();
    const order = [...el.querySelectorAll('[data-loan-id]')].map((row) => row.getAttribute('data-loan-id'));
    expect(order).toEqual(['car', 'card']);
    const card = el.querySelector('[data-loan-id="card"]')!;
    expect(card.textContent).toContain(i18n.t('planner.notWithin50'));
    expect(card.querySelector('[data-testid="negative-amortization"]')).not.toBeNull();
  });

  it('rejects a budget that is not a decimal without calling the server', async () => {
    await seed('owner');
    const { fixture, el } = await open();
    await calculate(fixture, '-5');
    expect(el.textContent).toContain(i18n.t('planner.budgetInvalid'));
    httpTesting.expectNone(PLAN_URL);
  });

  it('explains a missing exchange rate with the pairs from the problem', async () => {
    await seed('owner');
    const { fixture, el } = await open();
    await calculate(fixture, '100');
    for (const req of httpTesting.match(PLAN_URL)) {
      req.flush(
        {
          type: 'urn:home-harmony:error:exchange_rate_unavailable',
          title: 'Unprocessable',
          status: 422,
          code: 'EXCHANGE_RATE_UNAVAILABLE',
          detail: 'raw',
          missing_pairs: ['USD/MDL'],
        },
        { status: 422, statusText: 'Unprocessable Entity' },
      );
    }
    await settle();
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="planner-rate-missing"]')?.textContent).toContain(
      i18n.t('planner.rateMissingTitle', { pairs: 'USD/MDL' }),
    );
    expect(el.querySelector('[data-testid="planner-summary"]')).toBeNull();
    expect(el.querySelector('[data-testid="planner-idle"]')).toBeNull();
  });

  it('shows the restricted card without view_loans and loads nothing', async () => {
    await seed('guest', ['view_all_transactions']);
    const fixture = TestBed.createComponent(RepaymentPlanner);
    TestBed.tick();
    await settle();
    await fixture.whenStable();
    httpTesting.expectNone(`${API_URL}/loans?include_deleted=true`);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="debt-restricted-card"]')).not.toBeNull();
  });
});
