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
import type { AccountResponse } from '../../models/accounts-dto';
import { AccountsPortfolio } from './accounts-portfolio';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const M_OWNER = 'aaaa1111-1111-4111-8111-111111111111';
const M_MEMBER = 'bbbb2222-2222-4222-8222-222222222222';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const SAMPLE_ACCOUNTS: readonly AccountResponse[] = [
  {
    id: 'acc-1',
    family_id: FAMILY_1,
    owner_member_id: M_OWNER,
    name: 'MAIB Debit',
    kind: 'debit_card',
    currency: 'MDL',
    opening_balance: { amount: '1200.00', currency: 'MDL' },
    current_balance: { amount: '28450.00', currency: 'MDL' },
    credit_limit: null,
    last_four: '4821',
    bank_name: 'MAIB',
    color: '#2F6F4E',
    included_in_budget: true,
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
  },
  {
    id: 'acc-2',
    family_id: FAMILY_1,
    owner_member_id: M_MEMBER,
    name: 'Elena Visa Credit',
    kind: 'credit_card',
    currency: 'MDL',
    opening_balance: { amount: '0.00', currency: 'MDL' },
    current_balance: { amount: '-4250.00', currency: 'MDL' },
    credit_limit: { amount: '20000.00', currency: 'MDL' },
    last_four: '9034',
    bank_name: 'Victoriabank',
    color: '#B84A39',
    included_in_budget: true,
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
  },
];

describe('AccountsPortfolio', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AccountsPortfolio],
      providers: [
        provideRouter([{ path: 'onboarding', component: AccountsPortfolio }]),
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

  async function seedFamilies(
    role: Role,
    memberId = M_OWNER,
    permissions: readonly Permission[] = [],
    includeSecond = false,
  ): Promise<void> {
    const p = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_1, name: 'Astafiev Household', home_currency: 'MDL' },
          membership: {
            member_id: memberId,
            role,
            permissions,
            display_name: 'Current Member',
          },
        },
        ...(includeSecond
          ? [
              {
                family: { id: FAMILY_2, name: 'Summer House', home_currency: 'USD' },
                membership: {
                  member_id: M_OWNER,
                  role: 'owner' as const,
                  permissions: [],
                  display_name: 'Owner',
                },
              },
            ]
          : []),
      ],
    });
    await p;
  }

  /**
   * Runs effects so httpResource issues its requests. `fixture.whenStable()` would wait for them,
   * because an in-flight httpResource counts as a pending task.
   */
  async function startRequests(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
  }

  function flushMembersAndAccounts(items = SAMPLE_ACCOUNTS, includeDeleted = false): void {
    const membersReq = httpTesting.expectOne(`${API_URL}/families/${FAMILY_1}/members`);
    expect(membersReq.request.headers.get('X-Family-Id')).toBe(FAMILY_1);
    membersReq.flush({
      items: [
        { id: M_OWNER, display_name: 'Dmitri A.', role: 'owner' },
        { id: M_MEMBER, display_name: 'Elena A.', role: 'member' },
      ],
    });
    flushAccounts(items, includeDeleted);
  }

  function flushAccounts(items = SAMPLE_ACCOUNTS, includeDeleted = false): void {
    const expectedUrl = includeDeleted
      ? `${API_URL}/accounts?include_deleted=true`
      : `${API_URL}/accounts`;
    const accReq = httpTesting.expectOne(expectedUrl);
    expect(accReq.request.headers.get('X-Family-Id')).toBe(FAMILY_1);
    accReq.flush({ items });
  }

  it('allows Owner to create and manage all family accounts and filters by AccountKind', async () => {
    await seedFamilies('owner', M_OWNER);
    const fixture = TestBed.createComponent(AccountsPortfolio);
    await startRequests();

    flushMembersAndAccounts();
    await Promise.resolve();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="add-account-btn"]')).not.toBeNull();
    expect(el.querySelector('[data-edit-account-id="acc-1"]')).not.toBeNull();
    expect(el.querySelector('[data-edit-account-id="acc-2"]')).not.toBeNull();
    expect(el.textContent).toContain('28,450.00');
    expect(el.textContent).toContain('-4,250.00');
    expect(el.textContent).toContain('21%');

    // Filter to Credit Card only.
    el.querySelector<HTMLButtonElement>('[data-kind-filter="credit_card"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('[data-account-id="acc-1"]')).toBeNull();
    expect(el.querySelector('[data-account-id="acc-2"]')).not.toBeNull();
  });

  it('enforces ownership edit/delete gating for Member and scoped banner for Child', async () => {
    await seedFamilies('member', M_MEMBER);
    const fixture = TestBed.createComponent(AccountsPortfolio);
    await startRequests();
    flushMembersAndAccounts();
    await Promise.resolve();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="add-account-btn"]')).not.toBeNull();
    expect(el.querySelector('[data-edit-account-id="acc-1"]')).toBeNull();
    expect(el.querySelector('[data-delete-account-id="acc-1"]')).toBeNull();
    expect(el.querySelector('[data-edit-account-id="acc-2"]')).not.toBeNull();
    expect(el.querySelector('[data-delete-account-id="acc-2"]')).not.toBeNull();

    // Child role sees scoped notice.
    TestBed.resetTestingModule();
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AccountsPortfolio],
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

    await seedFamilies('child', 'm-child');
    const childFixture = TestBed.createComponent(AccountsPortfolio);
    await startRequests();
    flushMembersAndAccounts([SAMPLE_ACCOUNTS[0]]);
    await Promise.resolve();
    await childFixture.whenStable();

    const childEl = childFixture.nativeElement as HTMLElement;
    expect(childEl.querySelector('[data-testid="accounts-scoped-notice"]')).not.toBeNull();
    expect(childEl.querySelector('[data-testid="add-account-btn"]')).not.toBeNull();
  });

  it('renders read-only view for Guest(view_all_accounts) and blocks Guest(permissions = []) without API call', async () => {
    await seedFamilies('guest', 'm-guest', ['view_all_accounts']);
    const fixture = TestBed.createComponent(AccountsPortfolio);
    await startRequests();
    flushMembersAndAccounts();
    await Promise.resolve();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="add-account-btn"]')).toBeNull();
    expect(el.querySelector('[data-edit-account-id]')).toBeNull();
    expect(el.querySelector('[data-delete-account-id]')).toBeNull();
    expect(el.querySelector('[data-account-id="acc-1"]')).not.toBeNull();

    // Guest with permissions = [] fires zero GET /accounts requests.
    TestBed.resetTestingModule();
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AccountsPortfolio],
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

    await seedFamilies('guest', 'm-guest', []);
    const blockedFixture = TestBed.createComponent(AccountsPortfolio);
    await blockedFixture.whenStable();
    httpTesting.expectNone(`${API_URL}/accounts`);
    const blockedEl = blockedFixture.nativeElement as HTMLElement;
    expect(blockedEl.querySelector('[data-testid="accounts-restricted-card"]')).not.toBeNull();
  });

  it('reloads on includeDeleted & workspace switch and recovers from 410 FAMILY_DELETED', async () => {
    await seedFamilies('owner', M_OWNER, [], true);
    const fixture = TestBed.createComponent(AccountsPortfolio);
    await startRequests();
    flushMembersAndAccounts();
    await Promise.resolve();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const chk = el.querySelector<HTMLInputElement>('[data-testid="include-deleted-checkbox"]')!;
    chk.click();
    await startRequests();
    // Only the account list depends on includeDeleted; the member lookup is not refetched.
    flushAccounts(SAMPLE_ACCOUNTS, true);
    await Promise.resolve();
    await fixture.whenStable();

    // Workspace switch reloads with new X-Family-Id and evicts stale rows.
    store.selectFamily(FAMILY_2);
    await startRequests();

    httpTesting.expectOne(`${API_URL}/families/${FAMILY_2}/members`).flush({ items: [] });
    const reqF2 = httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`);
    expect(reqF2.request.headers.get('X-Family-Id')).toBe(FAMILY_2);
    const secretDetail = 'RAW_DSQL_FAMILY_GONE';
    reqF2.flush(
      {
        type: 'urn:home-harmony:error:family_deleted',
        title: 'Gone',
        status: 410,
        code: 'FAMILY_DELETED',
        detail: secretDetail,
      },
      { status: 410, statusText: 'Gone' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    expect(el.querySelector('app-family-deleted-card')).not.toBeNull();
    expect(el.textContent).not.toContain(secretDetail);
  });
});
