import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { CategoryLookupItem } from '../../../../shared/models/category-lookup';
import type { LoanLookupItem } from '../../../../shared/models/loan-lookup';
import type { RecurringPaymentResponse } from '../../models/recurring-dto';
import { RecurringFormDialog } from './recurring-form-dialog';

const API_URL = 'https://api.example.test/dev';
const ACC_MDL = 'aaaaaaaa-0000-4000-8000-000000000001';
const ACC_EUR = 'aaaaaaaa-0000-4000-8000-000000000002';
const CAT_UTIL = 'bbbbbbbb-0000-4000-8000-000000000001';
const LOAN_MDL = 'cccccccc-0000-4000-8000-000000000001';
const LOAN_EUR = 'cccccccc-0000-4000-8000-000000000002';

const ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: ACC_MDL,
    owner_member_id: 'm-1',
    name: 'MAIB Debit',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '4821',
    color: null,
    deleted_at: null,
  },
  {
    id: ACC_EUR,
    owner_member_id: 'm-1',
    name: 'Euro Card',
    kind: 'debit_card',
    currency: 'EUR',
    last_four: '9001',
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
  {
    id: 'bbbbbbbb-0000-4000-8000-000000000002',
    family_id: null,
    is_system: true,
    name: 'Salary',
    kind: 'income',
    icon: null,
    color: null,
    deleted_at: null,
  },
];

const LOANS: readonly LoanLookupItem[] = [
  {
    id: LOAN_MDL,
    name: 'Apartment Mortgage',
    lender: 'MAIB',
    loan_kind_name: 'Mortgage',
    current_balance: { amount: '400000.00', currency: 'MDL' },
    status: 'active',
    deleted_at: null,
  },
  {
    id: LOAN_EUR,
    name: 'Euro Auto Loan',
    lender: null,
    loan_kind_name: 'Auto',
    current_balance: { amount: '12000.00', currency: 'EUR' },
    status: 'active',
    deleted_at: null,
  },
];

const SAMPLE_ITEM: RecurringPaymentResponse = {
  id: 'dddddddd-0000-4000-8000-000000000001',
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Electricity',
  kind: 'utility',
  amount: { amount: '450.00', currency: 'MDL' },
  is_variable_amount: true,
  frequency: 'monthly',
  frequency_config: { due_day: 15 },
  next_due_date: '2026-12-15',
  monthly_share: { amount: '450.00', currency: 'MDL' },
  payment_account_id: ACC_MDL,
  category_id: CAT_UTIL,
  linked_loan_id: null,
  is_active: true,
  notes: 'Meter 4411',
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

describe('RecurringFormDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [RecurringFormDialog],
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

  async function openDialog(item: RecurringPaymentResponse | null = null) {
    const fixture = TestBed.createComponent(RecurringFormDialog);
    fixture.componentRef.setInput('item', item);
    fixture.componentRef.setInput('fallbackCurrency', 'MDL');
    fixture.componentRef.setInput('accounts', ACCOUNTS);
    fixture.componentRef.setInput('categories', CATEGORIES);
    fixture.componentRef.setInput('loans', LOANS);
    await fixture.whenStable();
    return fixture;
  }

  function setInput(el: HTMLElement, selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
  }

  function setSelect(el: HTMLElement, selector: string, value: string): void {
    const select = el.querySelector<HTMLSelectElement>(selector)!;
    select.value = value;
    select.dispatchEvent(new Event('input'));
    select.dispatchEvent(new Event('change'));
  }

  it('creates an insurance recurring payment with annual last-day schedule and same-currency linked loan', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;
    const saved: RecurringPaymentResponse[] = [];
    fixture.componentInstance.saved.subscribe((v) => saved.push(v));

    expect(el.querySelector('[data-testid="linked-loan-field"]')).toBeNull();

    setSelect(el, '#recurring-kind-select', 'insurance');
    setSelect(el, '#recurring-frequency-select', 'annual');
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="linked-loan-field"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="anchor-month-field"]')).not.toBeNull();
    const loanOpts = [...el.querySelectorAll('#recurring-linked-loan-select option')].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(loanOpts).toEqual(['', LOAN_MDL]);

    el.querySelector<HTMLButtonElement>('[data-testid="due-day-last-btn"]')?.click();
    setInput(el, '#recurring-name-input', 'Home Insurance');
    setInput(el, '#recurring-amount-input', '1200.00');
    setSelect(el, '#recurring-anchor-month-select', '3');
    setSelect(el, '#recurring-account-select', ACC_MDL);
    setSelect(el, '#recurring-category-select', CAT_UTIL);
    setSelect(el, '#recurring-linked-loan-select', LOAN_MDL);
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/recurring`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Home Insurance',
      kind: 'insurance',
      amount: { amount: '1200.00', currency: 'MDL' },
      is_variable_amount: false,
      frequency: 'annual',
      frequency_config: { due_day: 'last', anchor_month: 3 },
      payment_account_id: ACC_MDL,
      category_id: CAT_UTIL,
      linked_loan_id: LOAN_MDL,
      notes: null,
    });
    req.flush({
      ...SAMPLE_ITEM,
      name: 'Home Insurance',
      kind: 'insurance',
      frequency: 'annual',
      frequency_config: { due_day: 'last', anchor_month: 3 },
      linked_loan_id: LOAN_MDL,
    });
    await fixture.whenStable();
    expect(saved.length).toBe(1);
  });

  it('hides schedule for irregular frequency and keeps edit currency locked with is_active', async () => {
    const fixture = await openDialog(SAMPLE_ITEM);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[data-testid="locked-currency"]')?.textContent?.trim()).toBe('MDL');
    expect(el.querySelector('[data-testid="is-active-checkbox"]')).not.toBeNull();

    setSelect(el, '#recurring-frequency-select', 'irregular');
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="schedule-fields"]')).toBeNull();

    const activeBox = el.querySelector<HTMLInputElement>(
      '[data-testid="is-active-checkbox"] input',
    )!;
    activeBox.checked = false;
    activeBox.dispatchEvent(new Event('input'));
    activeBox.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/recurring/${SAMPLE_ITEM.id}`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toMatchObject({
      frequency: 'irregular',
      frequency_config: null,
      is_active: false,
    });
    req.flush({ ...SAMPLE_ITEM, frequency: 'irregular', frequency_config: null, is_active: false });
    await fixture.whenStable();
  });

  it('localizes server errors without leaking raw detail strings', async () => {
    const fixture = await openDialog(SAMPLE_ITEM);
    const el = fixture.nativeElement as HTMLElement;
    const secret = 'internal sql trace xyz_secret';

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/recurring/${SAMPLE_ITEM.id}`);
    req.flush(
      {
        type: 'urn:home-harmony:error:invalid_recurring_schedule',
        title: 'Unprocessable Entity',
        status: 422,
        detail: secret,
        code: 'INVALID_RECURRING_SCHEDULE',
      },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(i18n.t('errors.INVALID_RECURRING_SCHEDULE'));
    expect(alert?.textContent).not.toContain(secret);
  });

  it('blocks submit and sets aria-invalid via FieldError when required fields fail validation', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    httpTesting.expectNone(`${API_URL}/recurring`);
    expect(el.querySelector('#recurring-name-input')?.getAttribute('aria-invalid')).toBe('true');
  });
});
