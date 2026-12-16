import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../core/config/models/app-config';
import { WorkspaceStore } from '../../../core/context/stores/workspace';
import { I18nService } from '../../../core/i18n/services/i18n';
import { ThemeService } from '../../../core/theme/services/theme';
import { AppShell } from './app-shell';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const FAMILY_2 = '22222222-2222-4222-8222-222222222222';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('AppShell', () => {
  let store: WorkspaceStore;
  let httpTesting: HttpTestingController;
  let themeService: ThemeService;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [
        provideRouter([]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        {
          provide: AuthService,
          useValue: {
            user: () => ({ userId: 'u1', email: 'owner@example.com' }),
            logout: vi.fn(),
          },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    store = TestBed.inject(WorkspaceStore);
    httpTesting = TestBed.inject(HttpTestingController);
    themeService = TestBed.inject(ThemeService);
    i18n = TestBed.inject(I18nService);

    const loadPromise = store.loadFamilies();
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
        {
          family: { id: FAMILY_2, name: 'Shared Summer House', home_currency: 'USD' },
          membership: {
            member_id: 'm-guest',
            role: 'guest',
            permissions: [],
            display_name: 'Dmitri (Co-host)',
          },
        },
      ],
    });
    await loadPromise;
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('switches active workspace across 2+ families and adapts role-aware navigation', async () => {
    const fixture = TestBed.createComponent(AppShell);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Astafiev Household');
    expect(el.textContent).toContain(i18n.t('shell.nav.debt'));
    expect(el.querySelector('a[href="/workspace/loans"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/recurring"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/budget"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/goals"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/accounts"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/transactions"]')).not.toBeNull();

    // Open workspace switcher dropdown and select second workspace (Role::Guest)
    el.querySelector<HTMLButtonElement>('app-workspace-switcher button')?.click();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>(`[data-workspace-id="${FAMILY_2}"]`)?.click();
    await fixture.whenStable();

    expect(store.activeFamilyId()).toBe(FAMILY_2);
    expect(el.textContent).toContain('Shared Summer House');
    expect(el.textContent).toContain(i18n.t('shell.switchSuccess'));
    expect(el.textContent).not.toContain(i18n.t('shell.nav.debt'));
    expect(el.querySelector('a[href="/workspace/loans"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/recurring"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/budget"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/goals"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/accounts"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/transactions"]')).toBeNull();
  });

  it('shows Debt Planner and permission-gated S3 links for Guest according to custom flags', async () => {
    const loadPromise = store.loadFamilies(true);
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_2, name: 'Loan Co-signer House', home_currency: 'USD' },
          membership: {
            member_id: 'm-guest-loans',
            role: 'guest',
            permissions: [
              'view_loans',
              'view_all_transactions',
              'view_recurring',
              'view_budget',
              'view_goals',
            ],
            display_name: 'Co-signer',
          },
        },
      ],
    });
    await loadPromise;

    const fixture = TestBed.createComponent(AppShell);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(i18n.t('shell.nav.debt'));
    expect(el.querySelector('a[href="/workspace/loans"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/recurring"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/budget"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/goals"]')).not.toBeNull();
    expect(el.querySelector('a[href="/workspace/accounts"]')).toBeNull();
    expect(el.querySelector('a[href="/workspace/transactions"]')).not.toBeNull();
  });

  it('supports live theme and EN/RU locale switching from top controls', async () => {
    const fixture = TestBed.createComponent(AppShell);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const themeSelect = el.querySelector<HTMLSelectElement>('app-top-controls select')!;
    themeSelect.value = 'private-navy';
    themeSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(themeService.theme()).toBe('private-navy');
    expect(document.documentElement.dataset['theme']).toBe('private-navy');

    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('app-top-controls button'));
    const langBtn = buttons.find((b) => b.textContent?.trim() === 'EN');
    langBtn?.click();
    await vi.waitFor(() => {
      expect(i18n.locale()).toBe('ru');
    });
    await fixture.whenStable();

    expect(i18n.locale()).toBe('ru');
    expect(el.textContent).toContain(i18n.t('shell.nav.overview'));
  });
});
