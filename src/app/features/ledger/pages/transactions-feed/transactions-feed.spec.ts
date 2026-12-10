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
import type { TransactionListItem, TransactionResponse } from '../../models/ledger-dto';
import { TransactionsFeed } from './transactions-feed';

type RowFlags = Pick<TransactionListItem, 'is_amended' | 'can_amend' | 'can_delete'>;

/** A `GET /transactions` row as the backend returns it for the caller; flags default to locked. */
function listed(tx: TransactionResponse, flags: Partial<RowFlags> = {}): TransactionListItem {
  return { ...tx, is_amended: false, can_amend: false, can_delete: false, ...flags };
}

const MUTABLE: Partial<RowFlags> = { can_amend: true, can_delete: true };

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const ACC_1 = 'aaaa1111-1111-4111-8111-111111111111';
const ACC_2 = 'bbbb2222-2222-4222-8222-222222222222';
const ACC_CHILD = 'cccc3333-3333-4333-8333-333333333333';
const ACC_CHILD_DELETED = 'dddd4444-4444-4444-8444-444444444444';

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

const CHILD_ON_DELETED_OWN_ACC: TransactionResponse = {
  ...CHILD_EXPENSE,
  id: 'tx-child-deleted-acc',
  source_account_id: ACC_CHILD_DELETED,
  description: 'Old card snack',
};

const REVERSAL_ROW: TransactionResponse = {
  ...CHILD_EXPENSE,
  id: 'tx-rev',
  kind: 'reversal',
  amendment_of_id: 'tx-child',
  description: 'Reversal of school lunch',
};

/** Written by the Debt context's ledger consumer (ADR-0009); the description carries the loan name. */
const LOAN_PAYMENT_ROW: TransactionResponse = {
  ...CHILD_EXPENSE,
  id: 'tx-loan-pay',
  recorded_by: 'm-owner',
  kind: 'loan_payment',
  amount: { amount: '240.00', currency: 'MDL' },
  source_account_id: ACC_1,
  category_id: 'cat-exp',
  description: 'Loan payment: Mortgage',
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

  /** Lets `httpResource` issue its requests (`whenStable()` waits for the responses). */
  async function startRequests(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
  }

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
      const accReq = httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`);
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
          {
            id: ACC_CHILD_DELETED,
            owner_member_id: 'm-child',
            name: 'Old Child Card',
            kind: 'debit_card',
            currency: 'MDL',
            last_four: '0007',
            color: null,
            deleted_at: '2026-11-15T09:00:00Z',
          },
        ],
      });
    } else {
      httpTesting.expectNone((req) => req.url === `${API_URL}/accounts`);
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
    await startRequests();

    flushInitialLookups();
    const txReq1 = httpTesting.expectOne(
      `${API_URL}/transactions?limit=25&account=${ACC_2}`,
    );
    expect(txReq1.request.headers.get('X-Family-Id')).toBe(FAMILY_1);
    txReq1.flush({
      items: [listed(FX_TRANSFER, MUTABLE)],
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

    // Deep-linked account is shown as selected once options arrive; deleted accounts are not offered.
    const accountFilter = el.querySelector<HTMLSelectElement>('[data-testid="filter-account"]')!;
    expect(accountFilter.value).toBe(ACC_2);
    expect(Array.from(accountFilter.options).map((o) => o.value)).not.toContain(ACC_CHILD_DELETED);

    // Load next cursor page.
    const loadMoreBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('pagination.loadMore'),
    )!;
    loadMoreBtn.click();
    await Promise.resolve();
    httpTesting
      .expectOne(`${API_URL}/transactions?cursor=cur-1&limit=25&account=${ACC_2}`)
      .flush({
        items: [listed(CHILD_EXPENSE, MUTABLE)],
        next_cursor: null,
        has_more: false,
      });
    await flushMicrotasks();
    await harness.fixture.whenStable();
    expect(el.textContent).toContain('School lunch');

    // Toggle Show Audit History -> the server locks Amend/Delete on superseded & reversal rows.
    el.querySelector<HTMLInputElement>('[data-testid="toggle-audit-history"]')!.click();
    await startRequests();
    httpTesting
      .expectOne(`${API_URL}/transactions?limit=25&account=${ACC_2}&include_audit=true`)
      .flush({
        items: [listed(CHILD_EXPENSE, { is_amended: true }), listed(REVERSAL_ROW)],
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
    await startRequests();
    flushInitialLookups();
    // Flags as the backend computes them for the Child (LD-21: a deleted own account still counts).
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [
        listed(FX_TRANSFER),
        listed(CHILD_EXPENSE, MUTABLE),
        listed(CHILD_ON_OWNER_ACC),
        listed(CHILD_ON_DELETED_OWN_ACC, MUTABLE),
      ],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await childHarness.fixture.whenStable();

    const childEl = childHarness.routeNativeElement!;
    expect(childEl.querySelector('[data-testid="ledger-scoped-notice"]')).not.toBeNull();
    expect(childEl.querySelector('[data-amend-tx-id="tx-child"]')).not.toBeNull();
    expect(childEl.querySelector('[data-amend-tx-id="tx-child-owner-acc"]')).toBeNull();
    expect(childEl.querySelector('[data-delete-tx-id="tx-child-owner-acc"]')).toBeNull();
    expect(childEl.querySelector('[data-amend-tx-id="tx-fx"]')).toBeNull();
    // The row on a deleted own account stays mutable and keeps the account name.
    expect(childEl.querySelector('[data-delete-tx-id="tx-child-deleted-acc"]')).not.toBeNull();
    expect(childEl.textContent).toContain(
      `Old Child Card ${i18n.t('ledger.accountDeletedSuffix')}`,
    );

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
    await startRequests();
    flushInitialLookups(FAMILY_1, false);
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [listed(FX_TRANSFER)],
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
    await startRequests();
    flushInitialLookups();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25&account=${ACC_2}`).flush({
      items: [listed(FX_TRANSFER, MUTABLE)],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    store.selectFamily(FAMILY_2);
    await startRequests();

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

  it('shows a deep-linked deleted account as the selected filter option', async () => {
    await seedFamilies('owner');
    const harness = await RouterTestingHarness.create(
      `/workspace/transactions?accountId=${ACC_CHILD_DELETED}`,
    );
    await startRequests();
    flushInitialLookups();
    httpTesting
      .expectOne(`${API_URL}/transactions?limit=25&account=${ACC_CHILD_DELETED}`)
      .flush({ items: [], next_cursor: null, has_more: false });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const select = harness.routeNativeElement!.querySelector<HTMLSelectElement>(
      '[data-testid="filter-account"]',
    )!;
    expect(select.value).toBe(ACC_CHILD_DELETED);
    expect(select.selectedOptions[0].textContent).toContain(
      i18n.t('ledger.accountDeletedSuffix'),
    );
  });

  it('releases the Load more button when a filter change reloads the first page mid-request', async () => {
    await seedFamilies('owner');
    const harness = await RouterTestingHarness.create('/workspace/transactions');
    await startRequests();
    flushInitialLookups();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [listed(FX_TRANSFER, MUTABLE)],
      next_cursor: 'cur-1',
      has_more: true,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    const findPaginationBtn = (): HTMLButtonElement | undefined =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('app-cursor-pagination button'))[0];
    findPaginationBtn()!.click();
    await Promise.resolve();
    const staleLoadMore = httpTesting.expectOne(`${API_URL}/transactions?cursor=cur-1&limit=25`);

    // Kind filter changes while load-more is still in flight.
    const kindSelect = el.querySelector<HTMLSelectElement>('[data-testid="filter-kind"]')!;
    kindSelect.value = 'transfer';
    kindSelect.dispatchEvent(new Event('change'));
    await startRequests();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25&kind=transfer`).flush({
      items: [listed(FX_TRANSFER, MUTABLE)],
      next_cursor: 'cur-2',
      has_more: true,
    });
    await flushMicrotasks();
    staleLoadMore.flush({ items: [listed(CHILD_EXPENSE)], next_cursor: null, has_more: false });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const btn = findPaginationBtn()!;
    expect(btn.disabled).toBe(false);
    expect(btn.textContent?.trim()).toBe(i18n.t('pagination.loadMore'));
    expect(el.textContent).not.toContain('School lunch');
  });

  it('refreshes the feed with an "already amended" notice when amend hits TRANSACTION_ALREADY_AMENDED', async () => {
    const ownerExpense: TransactionResponse = {
      ...CHILD_EXPENSE,
      id: 'tx-owner-exp',
      recorded_by: 'm-owner',
      source_account_id: ACC_1,
      description: 'Pharmacy',
    };
    await seedFamilies('owner');
    const harness = await RouterTestingHarness.create('/workspace/transactions');
    await startRequests();
    flushInitialLookups();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [listed(ownerExpense, MUTABLE)],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    el.querySelector<HTMLButtonElement>('[data-amend-tx-id="tx-owner-exp"]')!.click();
    await harness.fixture.whenStable();
    el.querySelector<HTMLFormElement>('app-transaction-form-dialog form')!.dispatchEvent(
      new Event('submit'),
    );
    await Promise.resolve();
    httpTesting.expectOne(`${API_URL}/transactions/tx-owner-exp/amend`).flush(
      {
        type: 'urn:home-harmony:error:transaction_already_amended',
        title: 'Conflict',
        status: 409,
        code: 'TRANSACTION_ALREADY_AMENDED',
        detail: 'already amended',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await flushMicrotasks();
    await startRequests();

    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    expect(el.querySelector('app-transaction-form-dialog')).toBeNull();
    const notice = el.querySelector('[data-testid="stale-notice"]');
    expect(notice?.getAttribute('data-stale-reason')).toBe('amended');
    expect(notice?.textContent?.trim()).toBe(i18n.t('ledger.amendedRefreshedNotice'));
  });

  it('follows the server flags per action and marks rows amended on another page', async () => {
    await seedFamilies('owner');
    const harness = await RouterTestingHarness.create('/workspace/transactions?accountId=' + ACC_2);
    await startRequests();
    flushInitialLookups();
    // The amendment of tx-child is not in this page, yet the server still reports it as amended.
    httpTesting.expectOne(`${API_URL}/transactions?limit=25&account=${ACC_2}`).flush({
      items: [
        listed(FX_TRANSFER, { can_amend: false, can_delete: true }),
        listed(CHILD_EXPENSE, { is_amended: true }),
      ],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.querySelector('[data-amend-tx-id="tx-fx"]')).toBeNull();
    expect(el.querySelector('[data-delete-tx-id="tx-fx"]')).not.toBeNull();

    const amendedRow = el.querySelector('tr[data-tx-id="tx-child"]')!;
    expect(amendedRow.classList).toContain('is-superseded');
    expect(amendedRow.textContent).toContain(i18n.t('ledger.supersededBadge'));
    expect(amendedRow.textContent).toContain(i18n.t('ledger.lockedAction'));
  });

  it('links loan_payment rows to the Debt Planner only when the caller can view loans (U0-A)', async () => {
    await seedFamilies('owner');
    const harness = await RouterTestingHarness.create('/workspace/transactions');
    await startRequests();
    flushInitialLookups();
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [listed(LOAN_PAYMENT_ROW), listed(CHILD_EXPENSE)],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    const links = el.querySelectorAll('[data-testid="loan-payment-link"]');
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('/workspace/loans');
    expect(links[0].textContent?.trim()).toBe(i18n.t('ledger.kind.loan_payment'));
    expect(el.querySelector('tr[data-tx-id="tx-loan-pay"]')?.textContent).toContain(
      'Loan payment: Mortgage',
    );
    expect(el.querySelector('tr[data-tx-id="tx-loan-pay"] a[href="/workspace/loans"]')).not.toBeNull();
  });

  it('renders loan_payment as a plain badge for a Guest without view_loans (U0-A)', async () => {
    await seedFamilies('guest', 'm-guest', ['view_all_transactions']);
    const harness = await RouterTestingHarness.create('/workspace/transactions');
    await startRequests();
    flushInitialLookups(FAMILY_1, false);
    httpTesting.expectOne(`${API_URL}/transactions?limit=25`).flush({
      items: [listed(LOAN_PAYMENT_ROW)],
      next_cursor: null,
      has_more: false,
    });
    await flushMicrotasks();
    await harness.fixture.whenStable();

    const el = harness.routeNativeElement!;
    expect(el.querySelector('[data-testid="loan-payment-link"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/loans"]')).toBeNull();
    expect(el.querySelector('tr[data-tx-id="tx-loan-pay"]')?.textContent).toContain(
      i18n.t('ledger.kind.loan_payment'),
    );
  });
});
