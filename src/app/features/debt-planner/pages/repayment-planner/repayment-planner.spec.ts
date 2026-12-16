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
import type {
  LoanResponse,
  RepaymentStrategy,
  StoredRepaymentPlanResponse,
} from '../../models/debt-dto';
import { RepaymentPlanner } from './repayment-planner';

const API_URL = 'https://api.example.test/dev';
const FAMILY_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_URL = `${API_URL}/loans/repayment-plan/generate`;
const STORED_URL = (strategy: RepaymentStrategy) =>
  `${API_URL}/loans/repayment-plan?strategy=${strategy}`;
const NOT_FOUND = {
  type: 'urn:home-harmony:error:plan_not_found',
  title: 'Not Found',
  status: 404,
  code: 'PLAN_NOT_FOUND',
  detail: 'raw',
};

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
    linked_insurance_count: 0,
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

function plan(
  strategy: RepaymentStrategy,
  interest: string,
  saved: string,
  stored: Partial<StoredRepaymentPlanResponse> = {},
): StoredRepaymentPlanResponse {
  const cardFirst = strategy === 'avalanche';
  return {
    plan_id: `019b0000-0000-7000-8000-00000000000${cardFirst ? 1 : 2}`,
    generated_at: '2026-12-11T09:14:03Z',
    is_stale: false,
    extra_budget: m('3000.00'),
    extra_budget_source: 'request',
    exchange_rates: [],
    ...stored,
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
        debt_service_cost: m('100.00'),
      },
      {
        loan_id: 'card',
        payoff_month: cardFirst ? '2027-03' : null,
        payoff_month_index: cardFirst ? 2 : null,
        total_interest: m('41.10'),
        total_paid: m('1041.10'),
        remaining_balance: m(cardFirst ? '0.00' : '12.00'),
        has_negative_amortization: !cardFirst,
        debt_service_cost: m('100.00'),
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

  /** Answers the saved-plan reads: a plan, or `404 PLAN_NOT_FOUND` for `null`. */
  function flushStored(
    avalanche: StoredRepaymentPlanResponse | null,
    snowball: StoredRepaymentPlanResponse | null,
  ): void {
    for (const [strategy, body] of [
      ['avalanche', avalanche],
      ['snowball', snowball],
    ] as const) {
      const req = httpTesting.expectOne(STORED_URL(strategy));
      if (body) {
        req.flush(body);
      } else {
        req.flush(NOT_FOUND, { status: 404, statusText: 'Not Found' });
      }
    }
  }

  async function open(
    avalanche: StoredRepaymentPlanResponse | null = null,
    snowball: StoredRepaymentPlanResponse | null = null,
  ): Promise<{ fixture: ComponentFixture<RepaymentPlanner>; el: HTMLElement }> {
    const fixture = TestBed.createComponent(RepaymentPlanner);
    TestBed.tick();
    await settle();
    httpTesting.expectOne(`${API_URL}/loans?include_deleted=true`).flush({ items: LOANS });
    flushStored(avalanche, snowball);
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

  it('re-reads the saved plans only after both saves have answered', async () => {
    await seed('owner');
    const { fixture, el } = await open();
    await calculate(fixture, '100');
    const [avalanche, snowball] = httpTesting.match(PLAN_URL);
    avalanche.flush(
      { type: 'about:blank', title: 'Server error', status: 500, code: 'INTERNAL_ERROR', detail: 'raw' },
      { status: 500, statusText: 'Server Error' },
    );
    await settle();
    TestBed.tick();
    await settle();
    // Snowball is still saving: reading now could return its previous plan.
    httpTesting.expectNone(STORED_URL('snowball'));

    snowball.flush(plan('snowball', '130.45', '770.10'));
    await settle();
    TestBed.tick();
    await settle();
    flushStored(null, plan('snowball', '130.45', '770.10'));
    await settle();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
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
    TestBed.tick();
    await settle();
    // After a failure the page re-reads what is saved now.
    flushStored(null, null);
    await settle();
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="planner-rate-missing"]')?.textContent).toContain(
      i18n.t('planner.rateMissingTitle', { pairs: 'USD/MDL' }),
    );
    expect(el.querySelector('[data-testid="planner-summary"]')).toBeNull();
    expect(el.querySelector('[data-testid="planner-idle"]')).toBeNull();
  });

  describe('saved plans (U2, mock M12)', () => {
    it('opens on the saved plan, fills the budget from it and draws the chart', async () => {
      await seed('owner');
      const { el } = await open(
        plan('avalanche', '120.40', '780.15', {
          exchange_rates: [{ quote_currency: 'USD', rate: '17.6410', rate_date: '2026-12-11' }],
        }),
        plan('snowball', '130.45', '770.10', { generated_at: '2026-12-11T09:14:04Z' }),
      );

      expect(el.querySelector<HTMLInputElement>('#planner-budget-input')!.value).toBe('3000.00');
      expect(el.querySelector('[data-testid="planner-saved-on"]')?.textContent).toContain(
        '2026-12-11 09:14 UTC',
      );
      expect(el.querySelector('[data-testid="planner-saved-on"]')?.textContent).toContain(
        'USD 17.6410 (2026-12-11)',
      );
      expect(el.querySelector('[data-testid="planner-stale"]')).toBeNull();
      expect(el.querySelector('[data-testid="interest-saved-avalanche"]')?.textContent?.trim()).toBe('780.15');
      const chart = el.querySelector('[data-testid="debt-chart"]')!;
      expect(chart.getAttribute('aria-label')).toContain('2028-02');
      expect(el.querySelector('[data-testid="debt-chart-baseline"]')?.textContent).toContain('2029-06');
    });

    it('shows the no-plan state when nothing is saved', async () => {
      await seed('owner');
      const { el } = await open();
      expect(el.querySelector('[data-testid="planner-idle"]')?.textContent).toContain(
        i18n.t('planner.noPlanTitle'),
      );
      expect(el.querySelector<HTMLInputElement>('#planner-budget-input')!.value).toBe('');
      expect(el.querySelector('[role="alert"]')).toBeNull();
    });

    it('flags an out-of-date plan and recalculates it with the saved budget', async () => {
      await seed('owner');
      const { fixture, el } = await open(
        plan('avalanche', '120.40', '780.15', { is_stale: true, generated_at: '2026-12-08T18:02:00Z' }),
        plan('snowball', '130.45', '770.10', { is_stale: true, generated_at: '2026-12-08T18:02:01Z' }),
      );
      const banner = el.querySelector('[data-testid="planner-stale"]')!;
      expect(banner.textContent).toContain(i18n.t('planner.staleLoans'));
      expect(banner.textContent).toContain('2026-12-08 18:02 UTC');

      el.querySelector<HTMLButtonElement>('[data-testid="planner-recalculate"]')!.click();
      await fixture.whenStable();
      const requests = httpTesting.match(PLAN_URL);
      expect(requests.map((req) => req.request.body.extra_budget)).toEqual([m('3000.00'), m('3000.00')]);
      requests[0].flush(plan('avalanche', '120.40', '780.15'));
      requests[1].flush(plan('snowball', '130.45', '770.10'));
      await settle();
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="planner-stale"]')).toBeNull();
    });

    it('flags two strategies saved with different budgets', async () => {
      await seed('owner');
      const { el } = await open(
        plan('avalanche', '120.40', '780.15'),
        plan('snowball', '130.45', '770.10', { extra_budget: m('500.00') }),
      );
      expect(el.querySelector('[data-testid="planner-stale"]')?.textContent).toContain(
        i18n.t('planner.staleBudgets'),
      );
    });

    it('reads one month on the chart with the arrow keys', async () => {
      await seed('owner');
      const { fixture, el } = await open(
        plan('avalanche', '120.40', '780.15'),
        plan('snowball', '130.45', '770.10'),
      );
      const chart = el.querySelector<SVGElement>('[data-testid="debt-chart"]')!;
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="debt-chart-readout"]')?.textContent).toContain('2870.12');
      expect(el.querySelector('[data-testid="debt-chart-live"]')?.textContent).toContain('2026-12');

      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="debt-chart-readout"]')).toBeNull();
    });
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

  describe('Monthly Budget TDS default and DebtServiceCost (M18, LN-63..65)', () => {
    it('omits extra_budget in TDS default mode, renders source badge, and shows debt_service_cost column', async () => {
      await seed('owner');
      const { fixture, el } = await open();

      el.querySelector<HTMLButtonElement>('[data-testid="budget-mode-tds"]')!.click();
      el.querySelector<HTMLFormElement>('[data-testid="planner-form"]')!.dispatchEvent(
        new Event('submit'),
      );
      await fixture.whenStable();

      const requests = httpTesting.match(PLAN_URL);
      expect(requests.map((r) => r.request.body)).toEqual([
        { strategy: 'avalanche' },
        { strategy: 'snowball' },
      ]);
      requests[0].flush(
        plan('avalanche', '120.40', '780.15', {
          extra_budget: m('2190.00'),
          extra_budget_source: 'budget_active',
        }),
      );
      requests[1].flush(
        plan('snowball', '130.45', '770.10', {
          extra_budget: m('2190.00'),
          extra_budget_source: 'budget_active',
        }),
      );
      await settle();
      await fixture.whenStable();

      expect(el.querySelector('[data-testid="planner-budget-source"]')?.textContent?.trim()).toBe(
        i18n.t('planner.budgetSourceBadge.budget_active'),
      );
      expect(el.querySelector('[data-testid="debt-service-cost"]')?.textContent?.trim()).toBe(
        '100.00',
      );
    });

    it('renders EXTRA_BUDGET_REQUIRED with missing pairs and link to Monthly Budget without detail leak', async () => {
      await seed('owner');
      const { fixture, el } = await open();
      const secret = 'raw db trace secret';

      el.querySelector<HTMLFormElement>('[data-testid="planner-form"]')!.dispatchEvent(
        new Event('submit'),
      );
      await fixture.whenStable();

      for (const req of httpTesting.match(PLAN_URL)) {
        req.flush(
          {
            type: 'urn:home-harmony:error:extra_budget_required',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'EXTRA_BUDGET_REQUIRED',
            detail: secret,
            missing_pairs: ['EUR/MDL'],
          },
          { status: 422, statusText: 'Unprocessable Entity' },
        );
      }
      await settle();
      TestBed.tick();
      await settle();
      flushStored(null, null);
      await settle();
      await fixture.whenStable();

      const alert = el.querySelector('[data-testid="planner-tds-required"]');
      expect(alert).not.toBeNull();
      expect(alert?.textContent).toContain('EUR/MDL');
      expect(alert?.textContent).not.toContain(secret);
      expect(alert?.querySelector('a[href="/workspace/budget"]')).not.toBeNull();
    });
  });
});
