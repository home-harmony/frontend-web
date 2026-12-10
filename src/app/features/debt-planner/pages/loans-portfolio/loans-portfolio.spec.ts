import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { I18nService } from '../../../../core/i18n/services/i18n';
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

describe('LoansPortfolio (U0 frame)', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LoansPortfolio],
      providers: [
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

  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(LoansPortfolio);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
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
      const el = await render();

      expect(el.querySelector('[data-testid="debt-restricted-card"]') !== null).toBe(!canView);
      expect(el.querySelector('[data-testid="debt-portfolio-pending"]') !== null).toBe(canView);
      expect(el.textContent).toContain(
        i18n.t(canView ? 'debt.title' : 'debt.restrictedTitle'),
      );
    });
  }
});
