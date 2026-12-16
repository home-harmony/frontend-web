import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { UnknownWireValue } from '../../../../core/http/utils/response-schema';
import type { CategoryLookupItem } from '../../../../shared/models/category-lookup';
import type { BudgetResponse } from '../../models/budget-dto';
import { currentUtcYearMonth } from '../../utils/budget-policy';
import { MonthlyBudget } from './monthly-budget';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const CAT_UTIL = 'bbbbbbbb-0000-4000-8000-000000000001';
const CAT_FOOD = 'bbbbbbbb-0000-4000-8000-000000000002';

const CATEGORIES: readonly CategoryLookupItem[] = [
  {
    id: CAT_UTIL,
    family_id: null,
    is_system: true,
    name: 'Utilities',
    kind: 'expense',
    icon: null,
    color: null,
    deleted_at: null,
  },
  {
    id: CAT_FOOD,
    family_id: null,
    is_system: true,
    name: 'Groceries',
    kind: 'expense',
    icon: null,
    color: null,
    deleted_at: null,
  },
];

const YM = currentUtcYearMonth();

function makeBudget(overrides: Partial<BudgetResponse> = {}): BudgetResponse {
  return {
    id: 'b-1',
    family_id: FAMILY_1,
    year_month: `${YM.year}-${String(YM.month).padStart(2, '0')}`,
    status: 'draft',
    total_income_expected: { amount: '25000.00', currency: 'MDL' },
    envelopes: [
      {
        id: 'env-1',
        kind: 'committed',
        category_id: CAT_UTIL,
        limit_amount: { amount: '2000.00', currency: 'MDL' },
        order_index: 1,
        alert_threshold_percent: 80,
        spent: { amount: '450.00', currency: 'MDL' },
        remaining: { amount: '1550.00', currency: 'MDL' },
        alert_reached: false,
        spent_incomplete: false,
        missing_pairs: [],
      },
      {
        id: 'env-2',
        kind: 'discretionary',
        category_id: CAT_FOOD,
        limit_amount: { amount: '4000.00', currency: 'MDL' },
        order_index: 2,
        alert_threshold_percent: 80,
        spent: { amount: '3500.00', currency: 'MDL' },
        remaining: { amount: '500.00', currency: 'MDL' },
        alert_reached: true,
        spent_incomplete: false,
        missing_pairs: [],
      },
    ],
    loan_payments: {
      amount: { amount: '3500.00', currency: 'MDL' },
      spent: { amount: '1000.00', currency: 'MDL' },
    },
    total_committed: { amount: '5500.00', currency: 'MDL' },
    total_discretionary_limit: { amount: '4000.00', currency: 'MDL' },
    total_spent: { amount: '4950.00', currency: 'MDL' },
    spent_incomplete: false,
    missing_pairs: [],
    true_disposable_surplus: { amount: '15500.00', currency: 'MDL' },
    surplus_missing_pairs: [],
    created_at: '2026-12-01T00:00:00Z',
    created_by: 'm-1',
    approved_at: null,
    approved_by: null,
    ...overrides,
  };
}

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('MonthlyBudget', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [MonthlyBudget],
      providers: [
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
          family: { id: FAMILY_1, name: 'Primary', home_currency: 'MDL' },
          membership: { member_id: 'm-1', role, permissions, display_name: 'User' },
        },
        {
          family: { id: FAMILY_2, name: 'Backup', home_currency: 'EUR' },
          membership: { member_id: 'm-2', role: 'owner', permissions: [], display_name: 'Owner' },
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

  async function openPage(
    budget: BudgetResponse | null = makeBudget(),
    expectCategories = true,
  ) {
    const fixture = TestBed.createComponent(MonthlyBudget);
    TestBed.tick();
    await settle();
    const req = httpTesting.expectOne(`${API_URL}/budget/${YM.year}/${YM.month}`);
    if (budget) {
      req.flush(budget);
    } else {
      req.flush(
        {
          type: 'urn:home-harmony:error:budget_not_found',
          title: 'Not Found',
          status: 404,
          code: 'BUDGET_NOT_FOUND',
          detail: 'raw',
        },
        { status: 404, statusText: 'Not Found' },
      );
    }
    if (expectCategories) {
      httpTesting.expectOne(`${API_URL}/categories?include_deleted=true`).flush({ items: CATEGORIES });
    } else {
      httpTesting.expectNone(`${API_URL}/categories?include_deleted=true`);
    }
    await settle();
    await fixture.whenStable();
    return fixture;
  }

  it.each<[Role, readonly Permission[], boolean, boolean, boolean]>([
    ['owner', [], true, true, true],
    ['member', [], true, false, true],
    ['guest', ['view_budget'], true, false, false],
    ['guest', [], false, false, false],
    ['child', [], false, false, false],
  ])(
    'enforces 4-role RBAC for %s with permissions %j',
    async (role, permissions, canView, canManage, expectsCategories) => {
      await seed(role, permissions);
      if (!canView) {
        const fixture = TestBed.createComponent(MonthlyBudget);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[data-testid="budget-restricted-card"]')).not.toBeNull();
        httpTesting.expectNone(`${API_URL}/budget/${YM.year}/${YM.month}`);
        return;
      }

      const fixture = await openPage(makeBudget(), expectsCategories);
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="budget-pending-approval-banner"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="budget-edit-draft-btn"]') !== null).toBe(canManage);
      expect(el.querySelector('[data-testid="budget-approve-btn"]') !== null).toBe(canManage);
    },
  );

  it('allows Owner to create draft from 404 empty state, edit envelopes, and approve', async () => {
    await seed('owner');
    const fixture = await openPage(null);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[data-testid="budget-empty"]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="budget-create-draft-btn"]')!.click();
    await Promise.resolve();

    const createReq = httpTesting.expectOne(`${API_URL}/budget/${YM.year}/${YM.month}`);
    expect(createReq.request.method).toBe('POST');
    createReq.flush(makeBudget());
    await settle();
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="budget-pending-approval-banner"]')).not.toBeNull();

    // Open inline editor and submit updated income
    el.querySelector<HTMLButtonElement>('[data-testid="budget-edit-draft-btn"]')!.click();
    await fixture.whenStable();
    const incomeInput = el.querySelector<HTMLInputElement>('#budget-income-input')!;
    incomeInput.value = '26000.00';
    incomeInput.dispatchEvent(new Event('input'));
    incomeInput.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('[data-testid="budget-draft-form"]')!.dispatchEvent(
      new Event('submit'),
    );
    await Promise.resolve();

    const putReq = httpTesting.expectOne(`${API_URL}/budget/${YM.year}/${YM.month}/envelopes`);
    expect(putReq.request.method).toBe('PUT');
    expect((putReq.request.body as { total_income_expected: { amount: string } }).total_income_expected.amount).toBe('26000.00');
    putReq.flush(makeBudget({ total_income_expected: { amount: '26000.00', currency: 'MDL' } }));
    await settle();
    await fixture.whenStable();

    // Approve draft
    el.querySelector<HTMLButtonElement>('[data-testid="budget-approve-btn"]')!.click();
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>('[data-testid="confirm-approve-budget"]')!.click();
    await Promise.resolve();

    const approveReq = httpTesting.expectOne(`${API_URL}/budget/${YM.year}/${YM.month}/approve`);
    expect(approveReq.request.method).toBe('POST');
    approveReq.flush(makeBudget({ status: 'active', approved_at: '2026-12-16T10:00:00Z' }));
    await settle();
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="budget-locked-hint"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="budget-approve-btn"]')).toBeNull();
  });

  it('rejects duplicate envelope category client-side without issuing PUT', async () => {
    await seed('owner');
    const fixture = await openPage();
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>('[data-testid="budget-edit-draft-btn"]')!.click();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="budget-add-envelope-btn"]')!.click();
    await fixture.whenStable();

    const catSelect = el.querySelector<HTMLSelectElement>('#env-cat-2')!;
    catSelect.value = CAT_UTIL;
    catSelect.dispatchEvent(new Event('input'));
    catSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('[data-testid="budget-draft-form"]')!.dispatchEvent(
      new Event('submit'),
    );
    await fixture.whenStable();

    httpTesting.expectNone(`${API_URL}/budget/${YM.year}/${YM.month}/envelopes`);
    expect(el.textContent).toContain(i18n.t('budget.duplicateCategory'));
  });

  it('renders missing FX warning banner when spent_incomplete or TDS is null', async () => {
    await seed('member');
    const fixture = await openPage(
      makeBudget({
        spent_incomplete: true,
        missing_pairs: ['EUR/MDL'],
        true_disposable_surplus: null,
        surplus_missing_pairs: ['USD/MDL'],
      }),
    );
    const el = fixture.nativeElement as HTMLElement;

    const fxBanner = el.querySelector('[data-testid="budget-missing-fx-banner"]');
    expect(fxBanner).not.toBeNull();
    expect(fxBanner?.textContent).toContain('EUR/MDL');
    expect(fxBanner?.textContent).toContain('USD/MDL');
    expect(el.querySelector('[data-testid="budget-kpi-tds"]')?.textContent).toContain(
      i18n.t('budget.kpiTdsUnavailable'),
    );
  });

  it('evicts workspace and shows recovery card on 410 FAMILY_DELETED without raw detail leak', async () => {
    await seed('owner');
    const fixture = TestBed.createComponent(MonthlyBudget);
    TestBed.tick();
    await settle();

    httpTesting.expectOne(`${API_URL}/budget/${YM.year}/${YM.month}`).flush(
      {
        type: 'urn:home-harmony:error:family_deleted',
        title: 'Gone',
        status: 410,
        detail: 'raw secret sql trace',
        code: 'FAMILY_DELETED',
      },
      { status: 410, statusText: 'Gone' },
    );
    httpTesting.expectOne(`${API_URL}/categories?include_deleted=true`).flush({ items: [] });
    await settle();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(store.activeFamilyId()).toBe(FAMILY_2);
    expect(el.textContent).toContain(i18n.t('familyDeleted.title'));
    expect(el.textContent).not.toContain('raw secret sql trace');
  });

  it('renders unknown EnvelopeKind and unknown BudgetStatus with neutral fallbacks instead of dropping', async () => {
    await seed('owner');
    const unknown = 'future_value' as UnknownWireValue;
    const base = makeBudget();
    const fixture = await openPage({
      ...base,
      status: unknown,
      envelopes: [{ ...base.envelopes[0], kind: unknown }],
    });
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[data-testid="budget-status-badge"]')?.textContent?.trim()).toBe(
      i18n.t('common.unknownValue'),
    );
    expect(el.querySelector('[data-testid="budget-locked-hint"]')).toBeNull();
    const otherSection = el.querySelector('[data-testid="budget-other-section"]');
    expect(otherSection).not.toBeNull();
    expect(otherSection?.textContent).toContain(i18n.t('common.unknownValue'));
  });
});
