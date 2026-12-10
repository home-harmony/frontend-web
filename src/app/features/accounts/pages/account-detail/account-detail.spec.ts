import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountResponse, AccountSnapshotResponse } from '../../models/accounts-dto';
import { AccountDetail } from './account-detail';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const ACC_1 = 'aaaa1111-1111-4111-8111-111111111111';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const CREDIT_ACCOUNT: AccountResponse = {
  id: ACC_1,
  family_id: FAMILY_1,
  owner_member_id: 'm-owner',
  name: 'Victoriabank Credit',
  kind: 'credit_card',
  currency: 'MDL',
  opening_balance: { amount: '0.00', currency: 'MDL' },
  current_balance: { amount: '-4250.00', currency: 'MDL' },
  credit_limit: { amount: '20000.00', currency: 'MDL' },
  last_four: '9034',
  bank_name: 'Victoriabank',
  color: '#B84A39',
  included_in_budget: true,
  created_at: '2026-10-01T00:00:00Z',
  deleted_at: null,
};

const SNAP_1: AccountSnapshotResponse = {
  id: 'snap-2',
  account_id: ACC_1,
  year_month: '2026-11',
  closing_balance: { amount: '-4250.00', currency: 'MDL' },
  as_of: '2026-11-30T23:59:59Z',
  computed_at: '2026-12-01T00:05:00Z',
};

const SNAP_2: AccountSnapshotResponse = {
  id: 'snap-1',
  account_id: ACC_1,
  year_month: '2026-10',
  closing_balance: { amount: '450.00', currency: 'MDL' },
  as_of: '2026-10-31T23:59:59Z',
  computed_at: '2026-11-01T00:05:00Z',
};

describe('AccountDetail', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let router: Router;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'workspace/accounts', component: AccountDetail },
          { path: 'workspace/accounts/:accountId', component: AccountDetail },
          { path: 'workspace/transactions', component: AccountDetail },
          { path: 'onboarding', component: AccountDetail },
        ]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor, problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
    store = TestBed.inject(WorkspaceStore);
    router = TestBed.inject(Router);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  /**
   * Runs effects so httpResource issues its requests. `fixture.whenStable()` would wait for them,
   * because an in-flight httpResource counts as a pending task.
   */
  async function startRequests(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
  }

  async function flushMicrotasks(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  async function seedFamilies(includeSecond = false): Promise<void> {
    const p = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_1, name: 'Astafiev Household', home_currency: 'MDL' },
          membership: {
            member_id: 'm-owner',
            role: 'owner',
            permissions: [],
            display_name: 'Dmitri A.',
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
                  display_name: 'Dmitri A.',
                },
              },
            ]
          : []),
      ],
    });
    await p;
  }

  it('renders positive & negative snapshots chart/table, deep-links to ledger, and loads more via cursor', async () => {
    await seedFamilies();
    const harness = await RouterTestingHarness.create(`/workspace/accounts/${ACC_1}`);
    await startRequests();

    const accReq = httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}`);
    expect(accReq.request.headers.get('X-Family-Id')).toBe(FAMILY_1);
    accReq.flush(CREDIT_ACCOUNT);

    const snapReq1 = httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}/snapshots?limit=24`);
    snapReq1.flush({
      items: [SNAP_1],
      next_cursor: 'cur-2026-11',
      has_more: true,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.textContent).toContain('Victoriabank Credit');
    expect(el.textContent).toContain('-4,250.00');
    expect(el.querySelector('svg polyline')).toBeNull();
    expect(el.querySelectorAll('circle.chart-point-dot')).toHaveLength(1);

    const txLink = el.querySelector<HTMLAnchorElement>('[data-testid="view-account-transactions-link"]')!;
    expect(txLink.getAttribute('href')).toContain(`/workspace/transactions?accountId=${ACC_1}`);

    // Load more snapshots via cursor pagination.
    const loadMoreBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('pagination.loadMore'),
    )!;
    loadMoreBtn.click();
    await Promise.resolve();

    const snapReq2 = httpTesting.expectOne(
      `${API_URL}/accounts/${ACC_1}/snapshots?limit=24&cursor=cur-2026-11`,
    );
    snapReq2.flush({
      items: [SNAP_2],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    expect(el.querySelector('svg polyline')).not.toBeNull();
    expect(el.querySelectorAll('circle.chart-point-dot')).toHaveLength(2);
    expect(el.textContent).toContain('450.00');
  });

  it('renders empty snapshots state for new accounts and redirects on workspace switch', async () => {
    await seedFamilies(true);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const harness = await RouterTestingHarness.create(`/workspace/accounts/${ACC_1}`);
    await startRequests();

    httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}`).flush(CREDIT_ACCOUNT);
    httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}/snapshots?limit=24`).flush({
      items: [],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.querySelector('[data-testid="empty-snapshots-state"]')).not.toBeNull();

    store.selectFamily(FAMILY_2);
    await harness.fixture.whenStable();
    expect(navSpy).toHaveBeenCalledWith(['/workspace/accounts']);
  });

  it('releases the Load more button when the account reloads while load-more is in flight', async () => {
    const ACC_2 = 'bbbb2222-2222-4222-8222-222222222222';
    await seedFamilies();
    const harness = await RouterTestingHarness.create(`/workspace/accounts/${ACC_1}`);
    await startRequests();
    httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}`).flush(CREDIT_ACCOUNT);
    httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}/snapshots?limit=24`).flush({
      items: [SNAP_1],
      next_cursor: 'cur-2026-11',
      has_more: true,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    const findPaginationBtn = (): HTMLButtonElement | undefined =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('app-cursor-pagination button'))[0];
    findPaginationBtn()!.click();
    await Promise.resolve();
    const staleLoadMore = httpTesting.expectOne(
      `${API_URL}/accounts/${ACC_1}/snapshots?limit=24&cursor=cur-2026-11`,
    );

    // Navigate to another account (component reused) before the load-more response arrives.
    await harness.navigateByUrl(`/workspace/accounts/${ACC_2}`);
    await startRequests();
    httpTesting
      .expectOne(`${API_URL}/accounts/${ACC_2}`)
      .flush({ ...CREDIT_ACCOUNT, id: ACC_2, name: 'Second Card' });
    httpTesting.expectOne(`${API_URL}/accounts/${ACC_2}/snapshots?limit=24`).flush({
      items: [{ ...SNAP_1, id: 'snap-b', account_id: ACC_2 }],
      next_cursor: 'cur-b',
      has_more: true,
    });
    await flushMicrotasks();
    staleLoadMore.flush({ items: [SNAP_2], next_cursor: null, has_more: false });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const btn = findPaginationBtn()!;
    expect(btn.disabled).toBe(false);
    expect(btn.textContent?.trim()).toBe(i18n.t('pagination.loadMore'));
  });

  it('handles 404 ACCOUNT_NOT_FOUND without leaking raw backend detail', async () => {
    await seedFamilies();
    const harness = await RouterTestingHarness.create(`/workspace/accounts/${ACC_1}`);
    await startRequests();

    const secretDetail = 'INTERNAL_SQL_ROW_MISSING_XYZ';
    httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}`).flush(
      {
        type: 'urn:home-harmony:error:account_not_found',
        title: 'Not Found',
        status: 404,
        code: 'ACCOUNT_NOT_FOUND',
        detail: secretDetail,
      },
      { status: 404, statusText: 'Not Found' },
    );
    httpTesting.expectOne(`${API_URL}/accounts/${ACC_1}/snapshots?limit=24`).flush({
      items: [],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.querySelector('[data-testid="account-unavailable-card"]')).not.toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.ACCOUNT_NOT_FOUND'),
    );
    expect(el.textContent).not.toContain(secretDetail);
  });
});
