import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { LoanKindResponse, LoanResponse } from '../../models/debt-dto';
import { LoanFormDialog } from './loan-form-dialog';

const API_URL = 'https://api.example.test/dev';
const FAMILY_ID = '11111111-1111-4111-8111-111111111111';
const KIND_MORTGAGE = 'aaaaaaaa-0000-4000-8000-000000000001';
const KIND_LEASING = 'aaaaaaaa-0000-4000-8000-000000000002';
const KIND_PAWNSHOP = 'aaaaaaaa-0000-4000-8000-000000000003';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const KINDS: readonly LoanKindResponse[] = [
  { id: KIND_MORTGAGE, family_id: null, is_system: true, code: 'mortgage', name: 'Mortgage', deleted_at: null },
  { id: KIND_LEASING, family_id: FAMILY_ID, is_system: false, code: 'custom_0123456789ab', name: 'Leasing', deleted_at: null },
  {
    id: KIND_PAWNSHOP,
    family_id: FAMILY_ID,
    is_system: false,
    code: 'custom_ba9876543210',
    name: 'Pawnshop',
    deleted_at: '2026-11-01T00:00:00Z',
  },
];

const LOAN: LoanResponse = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  family_id: FAMILY_ID,
  name: 'Apartment mortgage',
  lender: 'MAIB',
  loan_kind_id: KIND_PAWNSHOP,
  loan_kind_name: 'Pawnshop',
  principal: { amount: '500000.00', currency: 'MDL' },
  current_balance: { amount: '412300.00', currency: 'MDL' },
  annual_interest_rate_percent: '8.5',
  monthly_payment: { amount: '4950.00', currency: 'MDL' },
  next_payment_date: '2027-01-05',
  payment_due_day: 5,
  opened_date: '2019-03-05',
  expected_payoff_date: null,
  status: 'active',
  linked_account_id: null,
  balance_source: 'manual',
  linked_insurance_count: 0,
  created_at: '2019-03-05T00:00:00Z',
  deleted_at: null,
};

describe('LoanFormDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LoanFormDialog],
      providers: [
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([problemDetailsInterceptor])),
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

  async function open(loan: LoanResponse | null): Promise<ComponentFixture<LoanFormDialog>> {
    const fixture = TestBed.createComponent(LoanFormDialog);
    fixture.componentRef.setInput('kinds', KINDS);
    fixture.componentRef.setInput('defaultCurrency', 'MDL');
    fixture.componentRef.setInput('loan', loan);
    await fixture.whenStable();
    return fixture;
  }

  function set(el: HTMLElement, selector: string, value: string): void {
    const control = el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    control.value = value;
    control.dispatchEvent(new Event('input'));
    control.dispatchEvent(new Event('change'));
  }

  async function submitForm(fixture: ComponentFixture<LoanFormDialog>): Promise<void> {
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit'));
    await Promise.resolve();
  }

  function fillRegister(el: HTMLElement): void {
    set(el, '#loan-kind-select', KIND_MORTGAGE);
    set(el, '#loan-name-input', '  Apartment mortgage ');
    set(el, '#loan-principal-input', '500000.00');
    set(el, '#loan-balance-input', '412300.00');
    set(el, '#loan-rate-input', '8.50');
    set(el, '#loan-monthly-input', '4950.00');
    set(el, '#loan-opened-input', '2019-03-05');
    set(el, '#loan-next-input', '2027-01-05');
  }

  it('registers a loan in one currency and leaves a blank due day to the server', async () => {
    const fixture = await open(null);
    const savedSpy = vi.fn();
    fixture.componentInstance.saved.subscribe(savedSpy);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="loan-credit-card-hint"]')).not.toBeNull();

    fillRegister(el);
    await fixture.whenStable();
    expect(el.querySelector<HTMLInputElement>('#loan-due-day-input')!.placeholder).toBe('5');

    await submitForm(fixture);
    const req = httpTesting.expectOne(`${API_URL}/loans`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Apartment mortgage',
      lender: null,
      loan_kind_id: KIND_MORTGAGE,
      principal: { amount: '500000.00', currency: 'MDL' },
      current_balance: { amount: '412300.00', currency: 'MDL' },
      annual_interest_rate_percent: '8.50',
      monthly_payment: { amount: '4950.00', currency: 'MDL' },
      next_payment_date: '2027-01-05',
      payment_due_day: null,
      opened_date: '2019-03-05',
      expected_payoff_date: null,
    });
    req.flush(LOAN, { status: 201, statusText: 'Created' });
    await vi.waitFor(() => expect(savedSpy).toHaveBeenCalledWith(LOAN));
  });

  describe('card link (U1, mock M9)', () => {
    const KIND_CARD = 'aaaaaaaa-0000-4000-8000-000000000009';
    const CARD_KINDS: readonly LoanKindResponse[] = [
      ...KINDS,
      { id: KIND_CARD, family_id: null, is_system: true, code: 'credit_card', name: 'Credit Card', deleted_at: null },
    ];
    const CARD = 'cccccccc-0000-4000-8000-000000000003';
    const ACCOUNTS: readonly AccountLookupItem[] = [
      { id: CARD, owner_member_id: 'm-1', name: 'Visa Gold', kind: 'credit_card', currency: 'MDL', last_four: '4410', color: null, deleted_at: null },
      { id: 'cccccccc-0000-4000-8000-000000000004', owner_member_id: 'm-1', name: 'Euro card', kind: 'credit_card', currency: 'EUR', last_four: null, color: null, deleted_at: null },
    ];

    async function openWithCards(
      loan: LoanResponse | null,
      accounts: readonly AccountLookupItem[] = ACCOUNTS,
    ): Promise<ComponentFixture<LoanFormDialog>> {
      const fixture = TestBed.createComponent(LoanFormDialog);
      fixture.componentRef.setInput('kinds', CARD_KINDS);
      fixture.componentRef.setInput('defaultCurrency', 'MDL');
      fixture.componentRef.setInput('accounts', accounts);
      fixture.componentRef.setInput('loan', loan);
      await fixture.whenStable();
      return fixture;
    }

    it('registers and links a card without sending a balance', async () => {
      const fixture = await openWithCards(null);
      const el = fixture.nativeElement as HTMLElement;
      // No picker until the Credit Card kind is chosen.
      expect(el.querySelector('[data-testid="card-link-section"]')).toBeNull();

      set(el, '#loan-kind-select', KIND_CARD);
      await fixture.whenStable();
      const options = [...el.querySelectorAll<HTMLOptionElement>('#loan-card-select option')].map(
        (option) => option.value,
      );
      expect(options).toEqual(['', CARD]);

      set(el, '#loan-card-select', CARD);
      set(el, '#loan-name-input', 'Visa Gold debt');
      set(el, '#loan-principal-input', '30000.00');
      set(el, '#loan-rate-input', '0');
      set(el, '#loan-monthly-input', '1500.00');
      set(el, '#loan-opened-input', '2024-03-05');
      set(el, '#loan-next-input', '2027-01-05');
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="derived-balance"]')).not.toBeNull();
      expect(el.querySelector('#loan-balance-input')).toBeNull();
      expect(el.textContent).toContain(i18n.t('loanDialog.registerLinkSubmit'));

      await submitForm(fixture);
      const req = httpTesting.expectOne(`${API_URL}/loans`);
      expect(req.request.body.linked_account_id).toBe(CARD);
      expect('current_balance' in req.request.body).toBe(false);
      req.flush({ ...LOAN, loan_kind_id: KIND_CARD, linked_account_id: CARD }, { status: 201, statusText: 'Created' });
      await fixture.whenStable();
    });

    it('says when no card in the currency is free', async () => {
      const fixture = await openWithCards(null, [ACCOUNTS[1]]);
      const el = fixture.nativeElement as HTMLElement;
      set(el, '#loan-kind-select', KIND_CARD);
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="no-linkable-card"]')).not.toBeNull();
      expect(el.querySelector('#loan-card-select')).toBeNull();
    });

    it('locks the kind of a linked loan on edit and points to the loan page', async () => {
      const fixture = await openWithCards({
        ...LOAN,
        loan_kind_id: KIND_CARD,
        loan_kind_name: 'Credit Card',
        linked_account_id: CARD,
        balance_source: 'linked_account',
      });
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('#loan-kind-select')).toBeNull();
      expect(el.querySelector('[data-testid="locked-kind"]')?.textContent).toContain('Credit Card');
      expect(el.querySelector('[data-testid="linked-card-note"]')?.textContent).toContain('Visa Gold ·4410');
    });
  });

  it('hides deleted kinds when registering', async () => {
    const fixture = await open(null);
    const options = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLOptionElement>(
        '#loan-kind-select option',
      ),
    ].map((option) => option.value);
    expect(options).toEqual(['', KIND_MORTGAGE, KIND_LEASING]);
  });

  it('blocks a due day that does not match the next payment date (LN-49)', async () => {
    const fixture = await open(null);
    const el = fixture.nativeElement as HTMLElement;
    fillRegister(el);
    set(el, '#loan-due-day-input', '6');
    await fixture.whenStable();

    await submitForm(fixture);
    await fixture.whenStable();
    httpTesting.expectNone(`${API_URL}/loans`);
    expect(el.querySelector('[data-testid="due-day-error"]')?.textContent?.trim()).toBe(
      i18n.t('loanDialog.dueDayMismatch'),
    );

    set(el, '#loan-due-day-input', '32');
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="due-day-error"]')?.textContent?.trim()).toBe(
      i18n.t('loanDialog.dueDayInvalid'),
    );
  });

  it('rejects float-like and out-of-range numbers without sending', async () => {
    const fixture = await open(null);
    const el = fixture.nativeElement as HTMLElement;
    fillRegister(el);
    set(el, '#loan-rate-input', '1000');
    set(el, '#loan-monthly-input', '0.00');
    await fixture.whenStable();

    await submitForm(fixture);
    await fixture.whenStable();
    httpTesting.expectNone(`${API_URL}/loans`);
    expect(el.textContent).toContain(i18n.t('loanDialog.rateInvalid'));
    expect(el.textContent).toContain(i18n.t('loanDialog.amountInvalid'));
  });

  it('locks principal, balance, currency and opening date on edit and keeps a deleted kind (LN-05)', async () => {
    const fixture = await open(LOAN);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="locked-principal"]')?.textContent?.trim()).toBe(
      '500000.00',
    );
    expect(el.querySelector('[data-testid="locked-balance"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="locked-opened"]')?.textContent?.trim()).toBe(
      '2019-03-05',
    );
    expect(el.querySelector('#loan-currency-input')).toBeNull();
    expect(el.querySelector('[data-testid="loan-immutable-notice"]')).not.toBeNull();

    const kindSelect = el.querySelector<HTMLSelectElement>('#loan-kind-select')!;
    expect(kindSelect.value).toBe(KIND_PAWNSHOP);
    const statusOptions = [
      ...el.querySelectorAll<HTMLOptionElement>('#loan-status-select option'),
    ].map((option) => option.value);
    expect(statusOptions).toEqual(['active', 'paused']);

    set(el, '#loan-status-select', 'paused');
    set(el, '#loan-monthly-input', '5000.00');
    await fixture.whenStable();
    await submitForm(fixture);

    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN.id}`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      name: 'Apartment mortgage',
      lender: 'MAIB',
      loan_kind_id: KIND_PAWNSHOP,
      annual_interest_rate_percent: '8.5',
      monthly_payment: { amount: '5000.00', currency: 'MDL' },
      next_payment_date: '2027-01-05',
      payment_due_day: 5,
      expected_payoff_date: null,
      status: 'paused',
    });
    req.flush({ ...LOAN, status: 'paused' });
    await Promise.resolve();
  });

  it('shows paid off as read-only and sends it back unchanged (LN-08)', async () => {
    const fixture = await open({ ...LOAN, status: 'paid_off' });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#loan-status-select')).toBeNull();
    expect(el.querySelector('[data-testid="locked-status"]')?.textContent?.trim()).toBe(
      i18n.t('debt.status.paid_off'),
    );

    await submitForm(fixture);
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN.id}`);
    expect(req.request.body.status).toBe('paid_off');
    req.flush({ ...LOAN, status: 'paid_off' });
    await Promise.resolve();
  });

  it('maps a 422 to its localized message and never shows the raw detail', async () => {
    const fixture = await open(null);
    const el = fixture.nativeElement as HTMLElement;
    fillRegister(el);
    await fixture.whenStable();
    await submitForm(fixture);

    const secret = 'RAW_DETAIL_LEAK';
    httpTesting.expectOne(`${API_URL}/loans`).flush(
      {
        type: 'urn:home-harmony:error:invalid_payment_due_day',
        title: 'Unprocessable Entity',
        status: 422,
        code: 'INVALID_PAYMENT_DUE_DAY',
        detail: secret,
      },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.INVALID_PAYMENT_DUE_DAY'),
    );
    expect(el.textContent).not.toContain(secret);
  });

  it('maps 410 LOAN_KIND_DELETED on edit', async () => {
    const fixture = await open({ ...LOAN, loan_kind_id: KIND_MORTGAGE });
    const el = fixture.nativeElement as HTMLElement;
    await submitForm(fixture);
    httpTesting.expectOne(`${API_URL}/loans/${LOAN.id}`).flush(
      {
        type: 'urn:home-harmony:error:loan_kind_deleted',
        title: 'Gone',
        status: 410,
        code: 'LOAN_KIND_DELETED',
        detail: 'gone',
      },
      { status: 410, statusText: 'Gone' },
    );
    await Promise.resolve();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.LOAN_KIND_DELETED'),
    );
  });
});
