import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { CategoryLookupItem } from '../../../../shared/models/category-lookup';
import type { LoanLookupItem } from '../../../../shared/models/loan-lookup';
import type {
  RecurringPaymentRecordResponse,
  RecurringPaymentResponse,
} from '../../models/recurring-dto';
import { RecurringList } from './recurring-list';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const ACC_MINE = 'aaaaaaaa-0000-4000-8000-000000000001';
const CAT_UTIL = 'bbbbbbbb-0000-4000-8000-000000000001';
const LOAN_1 = 'cccccccc-0000-4000-8000-000000000001';
const ITEM_1 = 'dddddddd-0000-4000-8000-000000000001';
const ITEM_2 = 'dddddddd-0000-4000-8000-000000000002';

const ITEMS: readonly RecurringPaymentResponse[] = [
  {
    id: ITEM_1,
    family_id: FAMILY_1,
    name: 'Home Insurance',
    kind: 'insurance',
    amount: { amount: '1200.00', currency: 'MDL' },
    is_variable_amount: false,
    frequency: 'annual',
    frequency_config: { due_day: 'last', anchor_month: 3 },
    next_due_date: '2027-03-31',
    monthly_share: { amount: '100.00', currency: 'MDL' },
    payment_account_id: ACC_MINE,
    category_id: CAT_UTIL,
    linked_loan_id: LOAN_1,
    is_active: true,
    notes: null,
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
  },
  {
    id: ITEM_2,
    family_id: FAMILY_1,
    name: 'Electricity',
    kind: 'utility',
    amount: { amount: '450.00', currency: 'MDL' },
    is_variable_amount: true,
    frequency: 'monthly',
    frequency_config: { due_day: 15 },
    next_due_date: '2026-12-15',
    monthly_share: { amount: '450.00', currency: 'MDL' },
    payment_account_id: ACC_MINE,
    category_id: CAT_UTIL,
    linked_loan_id: null,
    is_active: true,
    notes: null,
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
  },
];

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: ACC_MINE,
    owner_member_id: 'm-1',
    name: 'MAIB Debit',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '4821',
    color: null,
    deleted_at: null,
  },
];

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
];

const LOANS: readonly LoanLookupItem[] = [
  {
    id: LOAN_1,
    name: 'Apartment Mortgage',
    lender: 'MAIB',
    loan_kind_name: 'Mortgage',
    current_balance: { amount: '400000.00', currency: 'MDL' },
    status: 'active',
    deleted_at: null,
  },
];

const RECORDS: readonly RecurringPaymentRecordResponse[] = [
  {
    id: 'rec-2',
    recurring_payment_id: ITEM_1,
    actual_amount: { amount: '1200.00', currency: 'MDL' },
    paid_date: '2026-12-10',
    payment_account_id: ACC_MINE,
    category_id: CAT_UTIL,
    recorded_by: 'm-1',
    prev_next_due_date: '2027-03-31',
    ledger_status: 'ledgerized',
    linked_transaction_id: null,
    reversed_at: '2026-12-11T00:00:00Z',
    reversed_by: 'm-1',
    reversal_transaction_id: null,
    idempotency_key: 'k-2',
    created_at: '2026-12-10T00:00:00Z',
  },
  {
    id: 'rec-1',
    recurring_payment_id: ITEM_1,
    actual_amount: { amount: '1200.00', currency: 'MDL' },
    paid_date: '2026-11-10',
    payment_account_id: ACC_MINE,
    category_id: CAT_UTIL,
    recorded_by: 'm-1',
    prev_next_due_date: '2026-12-31',
    ledger_status: 'ledgerized',
    linked_transaction_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_transaction_id: null,
    idempotency_key: 'k-1',
    created_at: '2026-11-10T00:00:00Z',
  },
];

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('RecurringList', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [RecurringList],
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

  async function openPage(options: {
    readonly accountsLookup?: boolean;
    readonly categoriesLookup?: boolean;
    readonly loansLookup?: boolean;
  } = {}) {
    const { accountsLookup = true, categoriesLookup = true, loansLookup = true } = options;
    const fixture = TestBed.createComponent(RecurringList);
    TestBed.tick();
    await settle();
    httpTesting.expectOne(`${API_URL}/recurring`).flush({ items: ITEMS });
    if (accountsLookup) {
      httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`).flush({ items: ACCOUNTS });
    } else {
      httpTesting.expectNone(`${API_URL}/accounts?include_deleted=true`);
    }
    if (categoriesLookup) {
      httpTesting.expectOne(`${API_URL}/categories?include_deleted=true`).flush({ items: CATEGORIES });
    } else {
      httpTesting.expectNone(`${API_URL}/categories?include_deleted=true`);
    }
    if (loansLookup) {
      httpTesting.expectOne(`${API_URL}/loans`).flush({ items: LOANS });
    } else {
      httpTesting.expectNone(`${API_URL}/loans`);
    }
    await settle();
    await fixture.whenStable();
    return fixture;
  }

  it.each<[Role, readonly Permission[], boolean, boolean, boolean, boolean, boolean]>([
    ['owner', [], true, true, true, true, true],
    ['member', [], true, true, true, true, true],
    ['guest', ['view_recurring'], true, false, false, false, false],
    ['guest', [], false, false, false, false, false],
    ['child', [], false, false, false, false, false],
  ])(
    'enforces RBAC for %s with permissions %j',
    async (role, permissions, canView, canManage, expectsAccounts, expectsCategories, expectsLoans) => {
      await seed(role, permissions);
      if (!canView) {
        const fixture = TestBed.createComponent(RecurringList);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[data-testid="recurring-restricted-card"]')).not.toBeNull();
        httpTesting.expectNone(`${API_URL}/recurring`);
        return;
      }

      const fixture = await openPage({
        accountsLookup: expectsAccounts,
        categoriesLookup: expectsCategories,
        loansLookup: expectsLoans,
      });
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="add-recurring-btn"]') !== null).toBe(canManage);
      expect(el.querySelector('[data-testid="edit-recurring-btn"]') !== null).toBe(canManage);
      expect(el.querySelector('[data-testid="delete-recurring-btn"]') !== null).toBe(canManage);
      expect(el.querySelector('[data-testid="record-recurring-btn"]') !== null).toBe(canManage);
    },
  );

  it('reloads with include_inactive=true when toggle is checked', async () => {
    await seed('owner');
    const fixture = await openPage();
    const el = fixture.nativeElement as HTMLElement;

    const toggle = el.querySelector<HTMLInputElement>('[data-testid="include-inactive-toggle"]')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    TestBed.tick();
    await settle();

    httpTesting
      .expectOne(`${API_URL}/recurring?include_inactive=true`)
      .flush({ items: [...ITEMS, { ...ITEMS[1], id: 'item-inactive', is_active: false }] });
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="inactive-badge"]')).not.toBeNull();
  });

  it('opens payment history, offers Reverse only on newest non-reversed record, and reverses', async () => {
    await seed('member');
    const fixture = await openPage();
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>(`[data-recurring-id="${ITEM_1}"] [data-testid="history-recurring-btn"]`)!.click();
    TestBed.tick();
    await settle();

    httpTesting
      .expectOne(`${API_URL}/recurring/${ITEM_1}/records?limit=25`)
      .flush({ items: RECORDS, next_cursor: null, has_more: false });
    await settle();
    await fixture.whenStable();

    const reverseBtns = el.querySelectorAll('[data-testid="reverse-recurring-record-btn"]');
    expect(reverseBtns.length).toBe(1);
    expect(
      el.querySelector('[data-record-id="rec-1"] [data-testid="reverse-recurring-record-btn"]'),
    ).not.toBeNull();

    (reverseBtns[0] as HTMLButtonElement).click();
    await Promise.resolve();

    const reverseReq = httpTesting.expectOne(`${API_URL}/recurring/${ITEM_1}/records/rec-1/reverse`);
    expect(reverseReq.request.method).toBe('POST');
    reverseReq.flush({ ...RECORDS[1], reversed_at: '2026-12-16T10:00:00Z' });
    await settle();
    TestBed.tick();
    await settle();

    httpTesting.expectOne(`${API_URL}/recurring`).flush({ items: ITEMS });
    httpTesting
      .expectOne(`${API_URL}/recurring/${ITEM_1}/records?limit=25`)
      .flush({ items: RECORDS, next_cursor: null, has_more: false });
    await fixture.whenStable();
  });

  it('evicts workspace and shows recovery card on 410 FAMILY_DELETED', async () => {
    await seed('owner');
    const fixture = TestBed.createComponent(RecurringList);
    TestBed.tick();
    await settle();

    httpTesting.expectOne(`${API_URL}/recurring`).flush(
      {
        type: 'urn:home-harmony:error:family_deleted',
        title: 'Gone',
        status: 410,
        detail: 'raw backend secret',
        code: 'FAMILY_DELETED',
      },
      { status: 410, statusText: 'Gone' },
    );
    httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`).flush({ items: [] });
    httpTesting.expectOne(`${API_URL}/categories?include_deleted=true`).flush({ items: [] });
    httpTesting.expectOne(`${API_URL}/loans`).flush({ items: [] });
    await settle();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(store.activeFamilyId()).toBe(FAMILY_2);
    expect(el.textContent).toContain(i18n.t('familyDeleted.title'));
    expect(el.textContent).not.toContain('raw backend secret');
  });
});
