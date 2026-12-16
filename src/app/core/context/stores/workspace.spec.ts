import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { AuthService } from '../../auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../config/models/app-config';
import { problemDetailsInterceptor } from '../../http/interceptors/problem-details';
import { onboardingGuard, workspaceRequiredGuard } from '../guards/workspace';
import { ActiveFamilyStore } from './active-family';
import { WorkspaceStore } from './workspace';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';
const STALE_ID = '99999999-9999-4999-8999-999999999999';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('WorkspaceStore & workspace guards', () => {
  let store: WorkspaceStore;
  let activeFamilyStore: ActiveFamilyStore;
  let httpTesting: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    store = TestBed.inject(WorkspaceStore);
    activeFamilyStore = TestBed.inject(ActiveFamilyStore);
    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('handles 0 families and clears activeFamilyId', async () => {
    activeFamilyStore.setActiveFamilyId(FAMILY_1);

    const guardPromise = TestBed.runInInjectionContext(() =>
      workspaceRequiredGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
    const req = httpTesting.expectOne(`${API_URL}/profile/families`);
    req.flush({ items: [] });

    const guardResult = await guardPromise;
    expect(guardResult).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(guardResult as UrlTree)).toBe('/onboarding');
    expect(store.activeFamilyId()).toBeNull();
    expect(store.families()).toEqual([]);
  });

  it('auto-selects single family and redirects onboardingGuard to /workspace', async () => {
    const loadPromise = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_1, name: 'Solo Household', home_currency: 'MDL' },
          membership: {
            member_id: 'm-1',
            role: 'owner',
            permissions: [],
            display_name: 'Dmitri',
          },
        },
      ],
    });
    await loadPromise;

    expect(store.activeFamilyId()).toBe(FAMILY_1);
    expect(store.activeWorkspace()?.family.name).toBe('Solo Household');

    const onboardingResult = await TestBed.runInInjectionContext(() =>
      onboardingGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
    expect(onboardingResult).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(onboardingResult as UrlTree)).toBe('/workspace');
  });

  it('preserves valid stored family or falls back when stale, and bumps switchVersion on switch', async () => {
    activeFamilyStore.setActiveFamilyId(STALE_ID);

    const loadPromise = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_1, name: 'Primary', home_currency: 'MDL' },
          membership: {
            member_id: 'm-1',
            role: 'owner',
            permissions: [],
            display_name: 'Dmitri',
          },
        },
        {
          family: { id: FAMILY_2, name: 'Parents', home_currency: 'EUR' },
          membership: {
            member_id: 'm-2',
            role: 'member',
            permissions: [],
            display_name: 'Dmitri',
          },
        },
      ],
    });
    await loadPromise;

    expect(store.activeFamilyId()).toBe(FAMILY_1);
    expect(store.switchVersion()).toBe(0);

    expect(store.selectFamily(FAMILY_2)).toBe(true);
    expect(store.activeFamilyId()).toBe(FAMILY_2);
    expect(store.activeRole()).toBe('member');
    expect(store.switchVersion()).toBe(1);

    expect(store.selectFamily(STALE_ID)).toBe(false);
    expect(store.activeFamilyId()).toBe(FAMILY_2);
  });

  it('registers newly created family, updates profile, and clears state on reset()', () => {
    store.registerCreatedFamily(
      { id: FAMILY_2, name: 'New Home', home_currency: 'EUR' },
      'Alice',
      'm-owner-new',
    );

    expect(store.activeFamilyId()).toBe(FAMILY_2);
    expect(store.activeMemberId()).toBe('m-owner-new');
    expect(store.activeRole()).toBe('owner');
    expect(store.canAccessAccounts()).toBe(true);
    expect(store.canAccessLedger()).toBe(true);
    expect(store.families().length).toBe(1);

    store.applyFamilyProfileUpdate({ id: FAMILY_2, name: 'Renamed Home', home_currency: 'USD' });
    expect(store.activeWorkspace()?.family.name).toBe('Renamed Home');
    expect(store.activeWorkspace()?.family.home_currency).toBe('USD');

    store.reset();
    expect(store.families()).toEqual([]);
    expect(store.loaded()).toBe(false);
    expect(store.activeFamilyId()).toBeNull();
    expect(store.activeMemberId()).toBeNull();
  });

  it('evaluates RBAC selectors across Owner, Member, Child, and Guest (empty and custom permissions)', async () => {
    const loadPromise = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_1, name: 'Owner Home', home_currency: 'MDL' },
          membership: {
            member_id: 'm-owner',
            role: 'owner',
            permissions: [],
            display_name: 'Owner',
          },
        },
        {
          family: { id: FAMILY_2, name: 'Member Home', home_currency: 'EUR' },
          membership: {
            member_id: 'm-member',
            role: 'member',
            permissions: [],
            display_name: 'Member',
          },
        },
        {
          family: { id: '33333333-3333-4333-8333-333333333333', name: 'Child Home', home_currency: 'USD' },
          membership: {
            member_id: 'm-child',
            role: 'child',
            permissions: ['record_own_transactions', 'manage_own_accounts'],
            display_name: 'Child',
          },
        },
        {
          family: { id: '44444444-4444-4444-8444-444444444444', name: 'Guest Empty', home_currency: 'USD' },
          membership: {
            member_id: 'm-guest-0',
            role: 'guest',
            permissions: [],
            display_name: 'Guest Empty',
          },
        },
        {
          family: { id: '55555555-5555-4555-8555-555555555555', name: 'Guest Scoped', home_currency: 'EUR' },
          membership: {
            member_id: 'm-guest-1',
            role: 'guest',
            permissions: ['view_all_accounts', 'view_loans'],
            display_name: 'Guest Scoped',
          },
        },
      ],
    });
    await loadPromise;

    // Owner
    expect(store.activeMemberId()).toBe('m-owner');
    expect(store.canAccessAccounts()).toBe(true);
    expect(store.canViewAllAccounts()).toBe(true);
    expect(store.canManageOwnAccounts()).toBe(true);
    expect(store.canAccessLedger()).toBe(true);
    expect(store.canRecordOwnTransactions()).toBe(true);
    expect(store.canRecordAnyTransaction()).toBe(true);
    expect(store.canViewAllTransactions()).toBe(true);
    expect(store.canViewLoans()).toBe(true);
    expect(store.canManageLoans()).toBe(true);
    expect(store.canViewRecurring()).toBe(true);
    expect(store.canManageRecurring()).toBe(true);
    expect(store.canViewBudget()).toBe(true);
    expect(store.canManageBudget()).toBe(true);
    expect(store.canViewGoals()).toBe(true);
    expect(store.canManageGoals()).toBe(true);
    expect(store.canContributeToGoal()).toBe(true);

    // Member
    store.selectFamily(FAMILY_2);
    expect(store.activeMemberId()).toBe('m-member');
    expect(store.canAccessAccounts()).toBe(true);
    expect(store.canRecordAnyTransaction()).toBe(true);
    expect(store.canViewLoans()).toBe(true);
    expect(store.canManageLoans()).toBe(true);
    expect(store.canViewRecurring()).toBe(true);
    expect(store.canManageRecurring()).toBe(true);
    expect(store.canViewBudget()).toBe(true);
    expect(store.canManageBudget()).toBe(false);
    expect(store.canViewGoals()).toBe(true);
    expect(store.canManageGoals()).toBe(true);
    expect(store.canContributeToGoal()).toBe(true);

    // Child
    store.selectFamily('33333333-3333-4333-8333-333333333333');
    expect(store.activeMemberId()).toBe('m-child');
    expect(store.canAccessAccounts()).toBe(true);
    expect(store.canManageOwnAccounts()).toBe(true);
    expect(store.canViewAllAccounts()).toBe(false);
    expect(store.canAccessLedger()).toBe(true);
    expect(store.canRecordOwnTransactions()).toBe(true);
    expect(store.canRecordAnyTransaction()).toBe(false);
    expect(store.canViewAllTransactions()).toBe(false);
    expect(store.canViewLoans()).toBe(false);
    expect(store.canManageLoans()).toBe(false);
    expect(store.canViewRecurring()).toBe(false);
    expect(store.canManageRecurring()).toBe(false);
    expect(store.canViewBudget()).toBe(false);
    expect(store.canManageBudget()).toBe(false);
    expect(store.canViewGoals()).toBe(true);
    expect(store.canManageGoals()).toBe(false);
    expect(store.canContributeToGoal()).toBe(true);

    // Guest with permissions = []
    store.selectFamily('44444444-4444-4444-8444-444444444444');
    expect(store.activeMemberId()).toBe('m-guest-0');
    expect(store.canAccessAccounts()).toBe(false);
    expect(store.canViewAllAccounts()).toBe(false);
    expect(store.canManageOwnAccounts()).toBe(false);
    expect(store.canAccessLedger()).toBe(false);
    expect(store.canRecordOwnTransactions()).toBe(false);
    expect(store.canRecordAnyTransaction()).toBe(false);
    expect(store.canViewAllTransactions()).toBe(false);
    expect(store.canViewLoans()).toBe(false);
    expect(store.canManageLoans()).toBe(false);
    expect(store.canViewRecurring()).toBe(false);
    expect(store.canManageRecurring()).toBe(false);
    expect(store.canViewBudget()).toBe(false);
    expect(store.canManageBudget()).toBe(false);
    expect(store.canViewGoals()).toBe(false);
    expect(store.canManageGoals()).toBe(false);
    expect(store.canContributeToGoal()).toBe(false);

    // Guest with custom view_all_accounts + view_loans
    store.selectFamily('55555555-5555-4555-8555-555555555555');
    expect(store.canAccessAccounts()).toBe(true);
    expect(store.canViewAllAccounts()).toBe(true);
    expect(store.canManageOwnAccounts()).toBe(false);
    expect(store.canAccessLedger()).toBe(false);
    expect(store.canViewLoans()).toBe(true);
    // view_loans grants reading loans, never ManageLoans
    expect(store.canManageLoans()).toBe(false);
    expect(store.canViewRecurring()).toBe(false);
    expect(store.canViewBudget()).toBe(false);
    expect(store.canViewGoals()).toBe(false);
    expect(store.canManageGoals()).toBe(false);
    expect(store.canContributeToGoal()).toBe(false);
  });
});
