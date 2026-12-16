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
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { GoalContributionResponse, GoalResponse } from '../../models/goals-dto';
import { GoalsList } from './goals-list';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const ACC_CHILD = 'aaaaaaaa-0000-4000-8000-000000000001';
const ACC_OWNER = 'aaaaaaaa-0000-4000-8000-000000000002';
const GOAL_1 = 'eeeeeeee-0000-4000-8000-000000000001';
const GOAL_2 = 'eeeeeeee-0000-4000-8000-000000000002';

const GOALS: readonly GoalResponse[] = [
  {
    id: GOAL_1,
    family_id: FAMILY_1,
    name: 'Summer Trip',
    target_amount: { amount: '1200.00', currency: 'EUR' },
    target_date: '2027-06-01',
    linked_account_id: null,
    color: '#1A5F3E',
    icon: 'plane',
    status: 'in_progress',
    current_saved: { amount: '100.00', currency: 'EUR' },
    progress_percent: '8.33',
    pace: 'behind',
    required_monthly_contribution: { amount: '220.00', currency: 'EUR' },
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
  },
  {
    id: GOAL_2,
    family_id: FAMILY_1,
    name: 'Old Cancelled Goal',
    target_amount: { amount: '500.00', currency: 'MDL' },
    target_date: null,
    linked_account_id: null,
    color: null,
    icon: null,
    status: 'cancelled',
    current_saved: { amount: '0.00', currency: 'MDL' },
    progress_percent: '0.00',
    pace: null,
    required_monthly_contribution: null,
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
  },
];

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: ACC_CHILD,
    owner_member_id: 'm-1',
    name: 'Child EUR Wallet',
    kind: 'cash',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: null,
  },
  {
    id: ACC_OWNER,
    owner_member_id: 'm-other',
    name: 'Parent Card',
    kind: 'debit_card',
    currency: 'EUR',
    last_four: '4821',
    color: null,
    deleted_at: null,
  },
];

const CONTRIBUTIONS: readonly GoalContributionResponse[] = [
  {
    id: 'c-2',
    goal_id: GOAL_1,
    amount: { amount: '50.00', currency: 'EUR' },
    contributed_date: '2026-12-10',
    source_account_id: ACC_CHILD,
    destination_account_id: null,
    recorded_by: 'm-1',
    note: 'Allowance',
    ledger_status: 'not_applicable',
    linked_transaction_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_transaction_id: null,
    idempotency_key: 'k-2',
    created_at: '2026-12-10T00:00:00Z',
  },
  {
    id: 'c-1',
    goal_id: GOAL_1,
    amount: { amount: '50.00', currency: 'EUR' },
    contributed_date: '2026-12-05',
    source_account_id: ACC_OWNER,
    destination_account_id: null,
    recorded_by: 'm-other',
    note: 'Initial seed',
    ledger_status: 'not_applicable',
    linked_transaction_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_transaction_id: null,
    idempotency_key: 'k-1',
    created_at: '2026-12-05T00:00:00Z',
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

describe('GoalsList', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [GoalsList],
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

  async function openPage(expectAccounts = true) {
    const fixture = TestBed.createComponent(GoalsList);
    TestBed.tick();
    await settle();
    httpTesting.expectOne(`${API_URL}/goals`).flush({ items: GOALS });
    if (expectAccounts) {
      httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`).flush({ items: ACCOUNTS });
    } else {
      httpTesting.expectNone(`${API_URL}/accounts?include_deleted=true`);
    }
    await settle();
    await fixture.whenStable();
    return fixture;
  }

  it.each<[Role, readonly Permission[], boolean, boolean, boolean, boolean]>([
    ['owner', [], true, true, true, true],
    ['member', [], true, true, true, true],
    ['child', [], true, false, true, true],
    ['guest', ['view_goals'], true, false, false, false],
    ['guest', [], false, false, false, false],
  ])(
    'enforces 4-role RBAC for %s with permissions %j',
    async (role, permissions, canView, canManage, canContribute, expectsAccounts) => {
      await seed(role, permissions);
      if (!canView) {
        const fixture = TestBed.createComponent(GoalsList);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[data-testid="goals-restricted-card"]')).not.toBeNull();
        httpTesting.expectNone(`${API_URL}/goals`);
        return;
      }

      const fixture = await openPage(expectsAccounts);
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="add-goal-btn"]') !== null).toBe(canManage);
      expect(el.querySelector('[data-testid="edit-goal-btn"]') !== null).toBe(canManage);
      expect(el.querySelector('[data-testid="delete-goal-btn"]') !== null).toBe(canManage);
      expect(
        el.querySelector(`[data-goal-id="${GOAL_1}"] [data-testid="contribute-goal-btn"]`) !== null,
      ).toBe(canContribute);
      // Cancelled goal never allows new contributions or edits
      expect(
        el.querySelector(`[data-goal-id="${GOAL_2}"] [data-testid="contribute-goal-btn"]`),
      ).toBeNull();
      expect(el.querySelector('[data-testid="child-contribute-hint"]') !== null).toBe(role === 'child');
    },
  );

  it('filters goals by status pill', async () => {
    await seed('owner');
    const fixture = await openPage();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('[data-goal-id]').length).toBe(2);
    el.querySelector<HTMLButtonElement>('[data-goal-filter="cancelled"]')!.click();
    await fixture.whenStable();
    expect([...el.querySelectorAll('[data-goal-id]')].map((n) => n.getAttribute('data-goal-id'))).toEqual([
      GOAL_2,
    ]);
  });

  it('opens contribution history and allows Child to reverse own latest contribution (SG-33)', async () => {
    await seed('child');
    const fixture = await openPage(true);
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>(`[data-goal-id="${GOAL_1}"] [data-testid="history-goal-btn"]`)!.click();
    TestBed.tick();
    await settle();

    httpTesting
      .expectOne(`${API_URL}/goals/${GOAL_1}/contributions?limit=25`)
      .flush({ items: CONTRIBUTIONS, next_cursor: null, has_more: false });
    await settle();
    await fixture.whenStable();

    const reverseBtns = el.querySelectorAll('[data-testid="reverse-contribution-btn"]');
    expect(reverseBtns.length).toBe(1);
    (reverseBtns[0] as HTMLButtonElement).click();
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/goals/${GOAL_1}/contributions/c-2/reverse`);
    expect(req.request.method).toBe('POST');
    req.flush({ ...CONTRIBUTIONS[0], reversed_at: '2026-12-16T10:00:00Z' });
    await settle();
    TestBed.tick();
    await settle();

    httpTesting.expectOne(`${API_URL}/goals`).flush({ items: GOALS });
    httpTesting
      .expectOne(`${API_URL}/goals/${GOAL_1}/contributions?limit=25`)
      .flush({ items: CONTRIBUTIONS, next_cursor: null, has_more: false });
    await fixture.whenStable();
  });

  it('evicts workspace and shows recovery card on 410 FAMILY_DELETED without raw detail leak', async () => {
    await seed('owner');
    const fixture = TestBed.createComponent(GoalsList);
    TestBed.tick();
    await settle();

    httpTesting.expectOne(`${API_URL}/goals`).flush(
      {
        type: 'urn:home-harmony:error:family_deleted',
        title: 'Gone',
        status: 410,
        detail: 'raw sql trace secret',
        code: 'FAMILY_DELETED',
      },
      { status: 410, statusText: 'Gone' },
    );
    httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`).flush({ items: [] });
    await settle();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(store.activeFamilyId()).toBe(FAMILY_2);
    expect(el.textContent).toContain(i18n.t('familyDeleted.title'));
    expect(el.textContent).not.toContain('raw sql trace secret');
  });

  it('hides reverse button for Child when latest contribution uses another member account (SG-33)', async () => {
    await seed('child');
    const fixture = await openPage(true);
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>(`[data-goal-id="${GOAL_1}"] [data-testid="history-goal-btn"]`)!.click();
    TestBed.tick();
    await settle();

    httpTesting
      .expectOne(`${API_URL}/goals/${GOAL_1}/contributions?limit=25`)
      .flush({ items: [CONTRIBUTIONS[1]], next_cursor: null, has_more: false });
    await settle();
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="reverse-contribution-btn"]')).toBeNull();
  });

  it('maps reverse error via RFC 9457 without leaking detail, and paginates history with cursor', async () => {
    await seed('owner');
    const fixture = await openPage(true);
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>(`[data-goal-id="${GOAL_1}"] [data-testid="history-goal-btn"]`)!.click();
    TestBed.tick();
    await settle();

    httpTesting
      .expectOne(`${API_URL}/goals/${GOAL_1}/contributions?limit=25`)
      .flush({ items: [CONTRIBUTIONS[1]], next_cursor: 'cur-2', has_more: true });
    await settle();
    await fixture.whenStable();

    // Load next page via cursor
    el.querySelector<HTMLButtonElement>('app-cursor-pagination button')!.click();
    await Promise.resolve();
    httpTesting
      .expectOne(`${API_URL}/goals/${GOAL_1}/contributions?limit=25&cursor=cur-2`)
      .flush({
        items: [{ ...CONTRIBUTIONS[0], id: 'c-0', note: 'Older seed' }],
        next_cursor: null,
        has_more: false,
      });
    await settle();
    await fixture.whenStable();
    expect(el.textContent).toContain('Older seed');

    // Attempt reversal -> backend rejects 409 GOAL_CONTRIBUTION_NOT_REVERSIBLE
    el.querySelector<HTMLButtonElement>('[data-testid="reverse-contribution-btn"]')!.click();
    await Promise.resolve();
    httpTesting.expectOne(`${API_URL}/goals/${GOAL_1}/contributions/c-1/reverse`).flush(
      {
        type: 'urn:home-harmony:error:goal_contribution_not_reversible',
        title: 'Conflict',
        status: 409,
        detail: 'internal contribution id leak',
        code: 'GOAL_CONTRIBUTION_NOT_REVERSIBLE',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    await fixture.whenStable();

    expect(el.textContent).toContain(i18n.t('errors.GOAL_CONTRIBUTION_NOT_REVERSIBLE'));
    expect(el.textContent).not.toContain('internal contribution id leak');
  });

  it('clears open history/dialogs and reloads goals on workspace switch', async () => {
    await seed('owner');
    const fixture = await openPage(true);
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>(`[data-goal-id="${GOAL_1}"] [data-testid="history-goal-btn"]`)!.click();
    TestBed.tick();
    await settle();
    httpTesting
      .expectOne(`${API_URL}/goals/${GOAL_1}/contributions?limit=25`)
      .flush({ items: CONTRIBUTIONS, next_cursor: null, has_more: false });
    await settle();
    expect(el.querySelector('#goal-history-title')).not.toBeNull();

    store.selectFamily(FAMILY_2);
    TestBed.tick();
    await settle();

    httpTesting.expectOne(`${API_URL}/goals`).flush({ items: [] });
    httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`).flush({ items: [] });
    await settle();
    await fixture.whenStable();

    expect(el.querySelector('#goal-history-title')).toBeNull();
    expect(el.querySelector('[data-testid="goals-empty"]')).not.toBeNull();
  });
});
