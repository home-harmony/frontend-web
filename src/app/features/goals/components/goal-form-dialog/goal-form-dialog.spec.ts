import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { GoalResponse } from '../../models/goals-dto';
import { GoalFormDialog } from './goal-form-dialog';

const API_URL = 'https://api.example.test/dev';
const ACC_MDL = 'aaaaaaaa-0000-4000-8000-000000000001';
const ACC_EUR = 'aaaaaaaa-0000-4000-8000-000000000002';

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: ACC_MDL,
    owner_member_id: 'm-1',
    name: 'MAIB MDL',
    kind: 'bank_account',
    currency: 'MDL',
    last_four: null,
    color: null,
    deleted_at: null,
  },
  {
    id: ACC_EUR,
    owner_member_id: 'm-1',
    name: 'EUR Vault',
    kind: 'bank_account',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: null,
  },
];

const SAMPLE_GOAL: GoalResponse = {
  id: 'eeeeeeee-0000-4000-8000-000000000001',
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Summer Trip',
  target_amount: { amount: '1200.00', currency: 'MDL' },
  target_date: '2027-06-01',
  linked_account_id: ACC_MDL,
  color: '#1A5F3E',
  icon: 'plane',
  status: 'in_progress',
  current_saved: { amount: '200.00', currency: 'MDL' },
  progress_percent: '16.67',
  pace: 'on_track',
  required_monthly_contribution: { amount: '200.00', currency: 'MDL' },
  created_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('GoalFormDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [GoalFormDialog],
      providers: [
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor, problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  async function openDialog(goal: GoalResponse | null = null) {
    const fixture = TestBed.createComponent(GoalFormDialog);
    fixture.componentRef.setInput('goal', goal);
    fixture.componentRef.setInput('fallbackCurrency', 'MDL');
    fixture.componentRef.setInput('accounts', ACCOUNTS);
    await fixture.whenStable();
    return fixture;
  }

  function setInput(el: HTMLElement, selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
  }

  it('creates a goal with optional fields and same-currency account', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;
    const saved: GoalResponse[] = [];
    fixture.componentInstance.saved.subscribe((g) => saved.push(g));

    const accountOpts = [...el.querySelectorAll('#goal-linked-account-select option')].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(accountOpts).toEqual(['', ACC_MDL]);

    setInput(el, '#goal-name-input', 'Emergency Fund');
    setInput(el, '#goal-target-amount-input', '5000.00');
    setInput(el, '#goal-color-input', '#1A5F3E');
    setInput(el, '#goal-icon-input', 'shield');
    const accSelect = el.querySelector<HTMLSelectElement>('#goal-linked-account-select')!;
    accSelect.value = ACC_MDL;
    accSelect.dispatchEvent(new Event('input'));
    accSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/goals`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Emergency Fund',
      target_amount: { amount: '5000.00', currency: 'MDL' },
      target_date: null,
      linked_account_id: ACC_MDL,
      color: '#1A5F3E',
      icon: 'shield',
    });
    req.flush(SAMPLE_GOAL);
    await fixture.whenStable();
    expect(saved.length).toBe(1);
  });

  it('locks currency on edit, allows cancelling via status=cancelled, and localizes errors without detail leak', async () => {
    const fixture = await openDialog(SAMPLE_GOAL);
    const el = fixture.nativeElement as HTMLElement;
    const secret = 'internal db trace';

    expect(el.querySelector('[data-testid="goal-locked-currency"]')?.textContent?.trim()).toBe('MDL');
    const cancelBox = el.querySelector<HTMLInputElement>('[data-testid="cancel-goal-checkbox"] input')!;
    cancelBox.checked = true;
    cancelBox.dispatchEvent(new Event('input'));
    cancelBox.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/goals/${SAMPLE_GOAL.id}`);
    expect(req.request.method).toBe('PUT');
    expect((req.request.body as { status: string }).status).toBe('cancelled');
    req.flush(
      {
        type: 'urn:home-harmony:error:invalid_target_date',
        title: 'Unprocessable Entity',
        status: 422,
        detail: secret,
        code: 'INVALID_TARGET_DATE',
      },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(i18n.t('errors.INVALID_TARGET_DATE'));
    expect(alert?.textContent).not.toContain(secret);
  });

  it('validates invalid hex color and blocks submit with aria-invalid via FieldError', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;

    setInput(el, '#goal-name-input', 'Test Goal');
    setInput(el, '#goal-target-amount-input', '100.00');
    setInput(el, '#goal-color-input', 'not-a-hex');
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    httpTesting.expectNone(`${API_URL}/goals`);
    expect(el.querySelector('#goal-color-input')?.getAttribute('aria-invalid')).toBe('true');
  });
});
