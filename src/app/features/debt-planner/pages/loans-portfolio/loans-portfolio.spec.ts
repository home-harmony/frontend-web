import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { LoanKindResponse, LoanResponse } from '../../models/debt-dto';
import { LoansPortfolio } from './loans-portfolio';

const API_URL = 'https://api.example.test/dev';
const FAMILY_ID = '11111111-1111-4111-8111-111111111111';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const KIND_MORTGAGE = 'aaaaaaaa-0000-4000-8000-000000000001';
const KIND_CAR = 'aaaaaaaa-0000-4000-8000-000000000002';
const KIND_LEASING = 'aaaaaaaa-0000-4000-8000-000000000003';

const KINDS: readonly LoanKindResponse[] = [
  { id: KIND_MORTGAGE, family_id: null, is_system: true, code: 'mortgage', name: 'Mortgage', deleted_at: null },
  { id: KIND_CAR, family_id: null, is_system: true, code: 'car_loan', name: 'Car Loan', deleted_at: null },
  { id: KIND_LEASING, family_id: FAMILY_ID, is_system: false, code: 'custom_0123456789ab', name: 'Leasing', deleted_at: null },
];

function loan(
  id: string,
  kindId: string,
  balance: string,
  currency: string,
  status: LoanResponse['status'],
): LoanResponse {
  return {
    id,
    family_id: FAMILY_ID,
    name: `Loan ${id.slice(-1)}`,
    lender: null,
    loan_kind_id: kindId,
    loan_kind_name: 'Stale name',
    principal: { amount: '500000.00', currency },
    current_balance: { amount: balance, currency },
    annual_interest_rate_percent: '8.5',
    monthly_payment: { amount: '1000.00', currency },
    next_payment_date: '2027-01-05',
    payment_due_day: 5,
    opened_date: '2019-03-05',
    expected_payoff_date: null,
    status,
    linked_account_id: null,
    balance_source: 'manual',
    linked_insurance_count: 0,
    created_at: '2019-03-05T00:00:00Z',
    deleted_at: null,
  };
}

const LOANS: readonly LoanResponse[] = [
  loan('bbbbbbbb-0000-4000-8000-000000000001', KIND_MORTGAGE, '412300.00', 'MDL', 'active'),
  loan('bbbbbbbb-0000-4000-8000-000000000002', KIND_CAR, '96420.00', 'MDL', 'active'),
  loan('bbbbbbbb-0000-4000-8000-000000000003', KIND_LEASING, '8450.00', 'EUR', 'paused'),
];

const DELETED_LOAN: LoanResponse = {
  ...loan('bbbbbbbb-0000-4000-8000-000000000004', KIND_CAR, '1200.00', 'MDL', 'active'),
  deleted_at: '2026-10-02T00:00:00Z',
};

describe('LoansPortfolio', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LoansPortfolio],
      providers: [
        provideRouter([]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor])),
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

  let current: ComponentFixture<LoansPortfolio> | null = null;

  async function render(): Promise<{ fixture: ComponentFixture<LoansPortfolio>; el: HTMLElement }> {
    const fixture = TestBed.createComponent(LoansPortfolio);
    current = fixture;
    // `whenStable()` would wait on the open `httpResource` requests, so only start them here.
    await startRequests();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function startRequests(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
  }

  async function flushLists(
    loans: readonly LoanResponse[],
    kinds: readonly LoanKindResponse[],
    accounts: readonly AccountLookupItem[] = [],
  ): Promise<void> {
    httpTesting.expectOne(`${API_URL}/loans`).flush({ items: loans });
    httpTesting.expectOne(`${API_URL}/loan-kinds?include_deleted=true`).flush({ items: kinds });
    // Managers also load accounts for the register dialog's card picker (U1).
    for (const req of httpTesting.match(`${API_URL}/accounts?include_deleted=true`)) {
      req.flush({ items: accounts });
    }
    await current!.whenStable();
  }

  const cases: readonly [string, Role, readonly Permission[], boolean][] = [
    ['Owner', 'owner', [], true],
    ['Member', 'member', [], true],
    ['Child', 'child', ['record_own_transactions', 'manage_own_accounts'], false],
    ['Guest without view_loans', 'guest', ['view_all_transactions'], false],
    ['Guest with view_loans', 'guest', ['view_loans'], true],
  ];

  for (const [label, role, permissions, canView] of cases) {
    it(`${canView ? 'opens' : 'restricts'} the Debt Planner for ${label}`, async () => {
      await seed(role, permissions);
      const { el } = await render();
      if (canView) {
        await flushLists([], KINDS);
      } else {
        await current!.whenStable();
      }

      expect(el.querySelector('[data-testid="debt-restricted-card"]') !== null).toBe(!canView);
      expect(el.textContent).toContain(i18n.t(canView ? 'debt.title' : 'debt.restrictedTitle'));
      // Only Owner and Member manage loans; a Guest with view_loans is read-only.
      const manages = role === 'owner' || role === 'member';
      expect(el.querySelector('[data-testid="register-loan-btn"]') !== null).toBe(manages);
      expect(el.querySelector('[data-testid="debt-read-only-notice"]') !== null).toBe(
        canView && !manages,
      );
    });
  }

  it('shows the empty state with a register action for an Owner', async () => {
    await seed('owner');
    const { el } = await render();
    await flushLists([], KINDS);
    expect(el.querySelector('[data-testid="debt-empty-state"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="empty-register-btn"]')).not.toBeNull();
  });

  it('groups loans by kind and totals balances per currency without converting', async () => {
    await seed('owner');
    const { el } = await render();
    await flushLists(LOANS, KINDS);

    const groups = [...el.querySelectorAll<HTMLElement>('[data-kind-group]')].map(
      (group) => group.dataset['kindGroup'],
    );
    expect(groups).toEqual([KIND_CAR, KIND_LEASING, KIND_MORTGAGE]);
    expect(el.querySelector(`[data-kind-group="${KIND_MORTGAGE}"]`)?.textContent).toContain(
      i18n.t('debt.kind.mortgage'),
    );

    const summary = el.querySelector('[data-testid="loans-summary"]')!;
    const balances = [...summary.querySelectorAll<HTMLElement>('[data-total-currency]')].map(
      (node) => node.dataset['totalCurrency'],
    );
    expect(balances).toEqual(['EUR', 'MDL']);
    // 412300.00 + 96420.00 MDL; the EUR loan is never added in.
    expect(summary.querySelector('[data-total-currency="MDL"]')?.textContent).toContain('508');
    expect(el.querySelector(`[data-edit-loan-id="${LOANS[0].id}"]`)).not.toBeNull();
  });

  it('filters by status and lists deleted loans only with the toggle', async () => {
    await seed('owner');
    const { fixture, el } = await render();
    await flushLists(LOANS, KINDS);

    el.querySelector<HTMLButtonElement>('[data-status-filter="paused"]')!.click();
    await fixture.whenStable();
    const visible = [...el.querySelectorAll<HTMLElement>('[data-loan-id]')].map(
      (card) => card.dataset['loanId'],
    );
    expect(visible).toEqual([LOANS[2].id]);

    el.querySelector<HTMLInputElement>('[data-testid="include-deleted-checkbox"]')!.click();
    await startRequests();
    const req = httpTesting.expectOne(`${API_URL}/loans?include_deleted=true`);
    req.flush({ items: [...LOANS, DELETED_LOAN] });
    await fixture.whenStable();

    const deletedCard = el.querySelector<HTMLElement>(`[data-loan-id="${DELETED_LOAN.id}"]`);
    expect(deletedCard?.classList.contains('is-deleted')).toBe(true);
    expect(el.querySelector(`[data-edit-loan-id="${DELETED_LOAN.id}"]`)).toBeNull();
  });

  it('opens the loan kinds dialog read-only for a Guest', async () => {
    await seed('guest', ['view_loans']);
    const { fixture, el } = await render();
    await flushLists(LOANS, KINDS);
    expect(el.querySelector('[data-edit-loan-id]')).toBeNull();
    expect(el.querySelector('[data-delete-loan-id]')).toBeNull();

    el.querySelector<HTMLButtonElement>('[data-testid="loan-kinds-btn"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('app-loan-kinds-dialog')).not.toBeNull();
    expect(el.querySelector('[data-testid="add-kind-form"]')).toBeNull();
  });
});
