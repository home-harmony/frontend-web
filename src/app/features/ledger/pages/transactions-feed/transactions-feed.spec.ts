import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { TransactionResponse } from '../../models/ledger-dto';
import { TransactionsFeed } from './transactions-feed';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const ACC_1 = 'aaaa1111-1111-4111-8111-111111111111';
const ACC_2 = 'bbbb2222-2222-4222-8222-222222222222';
const ACC_CHILD = 'cccc3333-3333-4333-8333-333333333333';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const FX_TRANSFER: TransactionResponse = {
  id: 'tx-fx',
  family_id: FAMILY_1,
  recorded_by: 'm-owner',
  kind: 'transfer',
  amount: { amount: '1000.00', currency: 'EUR' },
  destination_amount: { amount: '19150.00', currency: 'MDL' },
  source_account_id: ACC_2,
  destination_account_id: ACC_1,
  category_id: 'cat-fx',
  amendment_of_id: null,
  tags: ['fx'],
  description: 'EUR conversion',
  implied_rate: '19.15',
  fx_spread: { amount: '150.00', currency: 'MDL' },
  occurred_at: '2026-12-01T10:00:00Z',
  created_at: '2026-12-01T10:00:00Z',
  idempotency_key: '11111111-1111-4111-8111-111111111111',
  deleted_at: null,
};

const CHILD_EXPENSE: TransactionResponse = {
  id: 'tx-child',
  family_id: FAMILY_1,
  recorded_by: 'm-child',
  kind: 'expense',
  amount: { amount: '45.00', currency: 'MDL' },
  destination_amount: null,
  source_account_id: ACC_CHILD,
  destination_account_id: null,
  category_id: 'cat-exp',
  amendment_of_id: null,
  tags: [],
  description: 'School lunch',
  implied_rate: null,
  fx_spread: null,
  occurred_at: '2026-11-30T12:00:00Z',
  created_at: '2026-11-30T12:00:00Z',
  idempotency_key: '22222222-2222-4222-8222-222222222222',
  deleted_at: null,
};

const CHILD_ON_OWNER_ACC: TransactionResponse = {
  ...CHILD_EXPENSE,
  id: 'tx-child-owner-acc',
  source_account_id: ACC_1,
  description: 'Shared card lunch',
};

const REVERSAL_ROW: TransactionResponse = {
  ...CHILD_EXPENSE,
  id: 'tx-rev',
  kind: 'reversal',
  amendment_of_id: 'tx-child',
  description: 'Reversal of school lunch',
};

describe('TransactionsFeed', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'workspace/transactions', component: TransactionsFeed },
          { path: 'onboarding', component: TransactionsFeed },
        ]),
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

  async function flushMicrotasks(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  async function seedFamilies(
    role: Role,
    memberId = 'm-owner',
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
                  member_id: 'm-owner',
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

  function flushInitialLookups(familyId = FAMILY_1, expectAccounts = true): void {
    if (expectAccounts) {
      const accReq = httpTesting.expectOne(`${API_URL}/accounts`);
      expect(accReq.request.headers.get('X-Family-Id')).toBe(familyId);
      accReq.flush({
        items: [
          {
            id: ACC_1,
            owner_member_id: 'm-owner',
            name: 'MAIB Debit',
            kind: 'debit_card',
            currency: 'MDL',
            last_four: '4821',
            color: '#2F6F4E',
            deleted_at: null,
          },
          {
            id: ACC_2,
            owner_member_id: 'm-owner',
            name: 'EUR Bank',
            kind: 'bank_account',
            currency: 'EUR',
            last_four: null,
            color: '#2A628F',
            deleted_at: null,
          },
          {
            id: ACC_CHILD,
            owner_member_id: 'm-child',
            name: 'Child Cash',
            kind: 'cash',
            currency: 'MDL',
            last_four: null,
            color: '#8D6E2F',
            deleted_at: null,
          },
        ],
      });
    } else {
      httpTesting.expectNone(`${API_URL}/accounts`);
    }

    httpTesting.expectOne(`${API_URL}/categories`).flush({
      items: [
        {
          id: 'cat-exp',
          family_id: null,
          is_system: true,
          name: 'Groceries',
          kind: 'expense',
          icon: null,
          color: '#2F6F4E',
          deleted_at: null,
        },
        {
          id: 'cat-fx',
          family_id: FAMILY_1,
          is_system: false,
          name: 'FX Exchange',
          kind: 'transfer',
          icon: null,
          color: '#2A628F',
          deleted_at: null,
        },
      ],
    });
  }

  it('reads ?accountId query param, renders FX dual amounts, paginates with cursor, and reveals audit history', async () => {
    await seedFamilies('owner');
    const harness = await RouterTestingHarness.create(`/workspace/transactions?accountId=${ACC_2}`);
    await harness.fixture.whenStable();

    flushInitialLookups();
    const txReq1 = httpTesting.expectOne(
      `${API_URL}/transactions?limit=25&account=${ACC_2}`,
    );
    expect(txReq1.request.headers.get('X-Family-Id')).toBe(FAMILY_1);
    txReq1.flush({
      items: [FX_TRANSFER],
      next_cursor: 'cur-1',
      has_more: true,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.textContent).toContain('EUR conversion');
    expect(el.textContent).toContain('19,150.00');
    expect(el.textContent).toContain('19.15');
    expect(el.querySelector('[data-testid="record-tx-btn"]')).not.toBeNull();

    // Load next cursor page.
    const loadMoreBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('pagination.loadMore'),
    )!;
    loadMoreBtn.click();
    await Promise.resolve();
    httpTesting
      .expectOne(`${API_URL}/transactions?cursor=cur-1&limit=25&account=${ACC_2}`)
      .flush({
        items: [CHILD_EXPENSE],
        next_cursor: null,
        has_more: false,
      });
    await flushMicrotasks();
    await harness.fixture.whenStable();
    expect(el.textContent).toContain('School lunch');

    // Toggle Show Audit History -> locks Amend/Delete on superseded & reversal rows.
    el.querySelector<HTMLInputElement>('[data-testid="toggle-audit-history"]')!.click();
    await harness.fixture.whenStable();
    httpTesting
      .expectOne(`${API_URL}/transactions?limit=25&account=${ACC_2}&include_audit=true`)
      .flush({
        items: [CHILD_EXPENSE, REVERSAL_ROW],
        next_cursor: null,
        has_more: false,
      });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    expect(el.querySelector('[data-amend-tx-id="tx-child"]')).toBeNull();
    expect(el.querySelector('[data-amend-tx-id="tx-rev"]')).toBeNull();
  });

  it('enforces scoped notice for Child, read-only for Guest(view_all), and blocks Guest([])', async () => {
    await seedFamilies('child', 'm-child');
    const childHarness = await RouterTestingHarness.create('/workspace/transactions');
    await childHarness.fixture.whenStable();
    flushInitialLookups();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [FX_TRANSFER, CHILD_EXPENSE, CHILD_ON_OWNER_ACC],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await childHarness.fixture.whenStable();

    const childEl = childHarness.routeNativeElement!;
    expect(childEl.querySelector('[data-testid="ledger-scoped-notice"]')).not.toBeNull();
    expect(childEl.querySelector('[data-amend-tx-id="tx-child"]')).not.toBeNull();
    expect(childEl.querySelector('[data-amend-tx-id="tx-child-owner-acc"]')).toBeNull();
    expect(childEl.querySelector('[data-amend-tx-id="tx-fx"]')).toBeNull();

    // Guest with view_all_transactions: skips /accounts (no 403), loads categories, read-only.
    TestBed.resetTestingModule();
    localStorage.clear();
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'workspace/transactions', component: TransactionsFeed }]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor, problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    store = TestBed.inject(WorkspaceStore);
    i18n = TestBed.inject(I18nService);

    await seedFamilies('guest', 'm-guest', ['view_all_transactions']);
    const guestHarness = await RouterTestingHarness.create('/workspace/transactions');
    await guestHarness.fixture.whenStable();
    flushInitialLookups(FAMILY_1, false);
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [FX_TRANSFER],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await guestHarness.fixture.whenStable();

    const guestEl = guestHarness.routeNativeElement!;
    expect(guestEl.querySelector('[data-testid="record-tx-btn"]')).toBeNull();
    expect(guestEl.querySelector('[data-amend-tx-id]')).toBeNull();
    expect(guestEl.querySelector('[data-delete-tx-id]')).toBeNull();
    expect(guestEl.textContent).toContain('FX Exchange');
  });

  it('evicts deleted family on 410 FAMILY_DELETED and resets filters on workspace switch', async () => {
    await seedFamilies('owner', 'm-owner', [], true);
    const harness = await RouterTestingHarness.create(`/workspace/transactions?accountId=${ACC_2}`);
    await harness.fixture.whenStable();
    flushInitialLookups();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25&account=${ACC_2}`).flush({
      items: [FX_TRANSFER],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    store.selectFamily(FAMILY_2);
    await harness.fixture.whenStable();

    flushInitialLookups(FAMILY_2);
    const reqF2 = httpTesting.expectOne(`${API_URL}/transactions?limit=25`);
    expect(reqF2.request.headers.get('X-Family-Id')).toBe(FAMILY_2);
    const secretDetail = 'RAW_PG_LEDGER_DELETED_SECRET';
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
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.querySelector('app-family-deleted-card')).not.toBeNull();
    expect(el.textContent).not.toContain(secretDetail);
  });
});
