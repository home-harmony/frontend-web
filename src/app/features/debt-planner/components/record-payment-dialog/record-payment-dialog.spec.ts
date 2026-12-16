import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { LoanDetailResponse, LoanPaymentResponse } from '../../models/debt-dto';
import { RecordPaymentDialog } from './record-payment-dialog';

const API_URL = 'https://api.example.test/dev';
const LOAN_ID = 'bbbbbbbb-0000-4000-8000-000000000001';
const ACC_MAIB = 'cccccccc-0000-4000-8000-000000000001';
const ACC_SAVINGS = 'cccccccc-0000-4000-8000-000000000002';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const LOAN: LoanDetailResponse = {
  id: LOAN_ID,
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Apartment mortgage',
  lender: 'MAIB',
  loan_kind_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  loan_kind_name: 'Mortgage',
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
  suggested_next_payment: {
    amount: { amount: '4950.00', currency: 'MDL' },
    principal_portion: { amount: '2029.54', currency: 'MDL' },
    interest_portion: { amount: '2920.46', currency: 'MDL' },
  },
};

/** A complete `LoanPaymentResponse`: the service parses write responses (ADR-0025 rule 17). */
function paymentResponse(id: string): LoanPaymentResponse {
  return {
    id,
    loan_id: LOAN_ID,
    paid_date: '2026-12-10',
    amount: { amount: '4950.00', currency: 'MDL' },
    principal_portion: { amount: '2029.54', currency: 'MDL' },
    interest_portion: { amount: '2920.46', currency: 'MDL' },
    remaining_balance: { amount: '410270.46', currency: 'MDL' },
    source_account_id: ACC_MAIB,
    destination_account_id: null,
    source_amount: null,
    recorded_by: 'm-1',
    purpose: 'installment',
    ledger_status: 'pending',
    linked_transaction_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_transaction_id: null,
    idempotency_key: '0b1c2d3e-0000-4000-8000-000000000001',
    created_at: '2026-12-10T09:00:00Z',
  };
}

const PAYERS: readonly AccountLookupItem[] = [
  { id: ACC_MAIB, owner_member_id: 'm-1', name: 'MAIB Debit', kind: 'debit_card', currency: 'MDL', last_four: '4821', color: null, deleted_at: null },
  { id: ACC_SAVINGS, owner_member_id: 'm-1', name: 'Savings', kind: 'bank_account', currency: 'MDL', last_four: null, color: null, deleted_at: null },
];

describe('RecordPaymentDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [RecordPaymentDialog],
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
    vi.useRealTimers();
  });

  async function open(): Promise<{
    fixture: ComponentFixture<RecordPaymentDialog>;
    el: HTMLElement;
    recorded: ReturnType<typeof vi.fn>;
  }> {
    const fixture = TestBed.createComponent(RecordPaymentDialog);
    const recorded = vi.fn();
    fixture.componentInstance.recorded.subscribe(recorded);
    fixture.componentRef.setInput('loan', LOAN);
    fixture.componentRef.setInput('payers', PAYERS);
    fixture.componentRef.setInput('latestPaidDate', '2026-12-05');
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement, recorded };
  }

  function set(el: HTMLElement, selector: string, value: string): void {
    const control = el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    control.value = value;
    control.dispatchEvent(new Event('input'));
    control.dispatchEvent(new Event('change'));
  }

  async function continueToConfirm(fixture: ComponentFixture<RecordPaymentDialog>): Promise<void> {
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLFormElement>('[data-testid="payment-form"]')!
      .dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  it('pre-fills an installment from the suggested split and records it after confirming', async () => {
    const { fixture, el, recorded } = await open();
    expect(el.querySelector<HTMLInputElement>('#payment-amount-input')!.value).toBe('4950.00');
    expect(el.querySelector<HTMLInputElement>('#payment-principal-input')!.value).toBe('2029.54');
    expect(el.querySelector<HTMLInputElement>('#payment-date-input')!.value).toBe('2026-12-10');
    expect(el.querySelector<HTMLSelectElement>('#payment-account-select')!.value).toBe(ACC_MAIB);
    expect(el.querySelector('[data-testid="split-ok"]')).not.toBeNull();

    await continueToConfirm(fixture);
    expect(el.querySelector('[data-testid="payment-confirm"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="confirm-next-date"]')?.textContent).toContain('2027-02-05');
    expect(el.querySelector('[data-testid="confirm-balance-after"]')?.textContent).toContain('410');

    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
    expect(req.request.method).toBe('POST');
    const body = req.request.body;
    expect(body).toEqual({
      amount: { amount: '4950.00', currency: 'MDL' },
      principal_portion: { amount: '2029.54', currency: 'MDL' },
      interest_portion: { amount: '2920.46', currency: 'MDL' },
      paid_date: '2026-12-10',
      source_account_id: ACC_MAIB,
      purpose: 'installment',
      idempotency_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    req.flush(paymentResponse('p-1'), { status: 201, statusText: 'Created' });
    await vi.waitFor(() => expect(recorded).toHaveBeenCalledTimes(1));
  });

  describe('payer in another currency (LN-55, mock M13)', () => {
    const ACC_EUR = 'cccccccc-0000-4000-8000-000000000003';
    const EUR_PAYER: AccountLookupItem = {
      id: ACC_EUR,
      owner_member_id: 'm-1',
      name: 'Euro savings',
      kind: 'bank_account',
      currency: 'EUR',
      last_four: '0912',
      color: null,
      deleted_at: null,
    };
    const RATE_URL = `${API_URL}/exchange-rates`;
    const rate = (value: string, date = '2026-12-10') => ({
      base_currency: 'EUR',
      quote_currency: 'MDL',
      rate: value,
      rate_date: date,
      provider: 'bnm',
      is_derived: true,
    });

    async function openWithEur(): Promise<{
      fixture: ComponentFixture<RecordPaymentDialog>;
      el: HTMLElement;
    }> {
      const fixture = TestBed.createComponent(RecordPaymentDialog);
      fixture.componentRef.setInput('loan', LOAN);
      fixture.componentRef.setInput('payers', [...PAYERS, EUR_PAYER]);
      fixture.componentRef.setInput('latestPaidDate', '2026-12-05');
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      set(el, '#payment-account-select', ACC_EUR);
      // The rate request keeps the app unstable until flushed: tick, do not wait.
      TestBed.tick();
      return { fixture, el };
    }

    function flushRate(date: string, body: object | null): void {
      const req = httpTesting.expectOne((r) => r.url === RATE_URL && r.params.get('date') === date);
      expect(req.request.params.get('base_currency')).toBe('EUR');
      expect(req.request.params.get('quote_currency')).toBe('MDL');
      if (body) {
        req.flush(body);
      } else {
        req.flush(
          {
            type: 'about:blank',
            title: 'x',
            status: 422,
            code: 'EXCHANGE_RATE_UNAVAILABLE',
            detail: 'raw',
            missing_pairs: ['MDL/EUR'],
          },
          { status: 422, statusText: 'Unprocessable Entity' },
        );
      }
    }

    it('groups the payers by currency and asks for nothing extra in the loan currency', async () => {
      const { el } = await open();
      const groups = [...el.querySelectorAll('#payment-account-select optgroup')];
      expect(groups.map((g) => g.getAttribute('label'))).toEqual(['In MDL']);
      expect(el.querySelector('[data-testid="payment-fx"]')).toBeNull();
    });

    it('pre-fills the converted amount at the official rate and sends it as source_amount', async () => {
      const { fixture, el } = await openWithEur();
      flushRate('2026-12-10', rate('0.05128205'));
      await fixture.whenStable();
      // 4950.00 MDL × 0.05128205 = 253.84614... → 253.85 EUR
      expect(el.querySelector<HTMLInputElement>('#payment-source-amount')!.value).toBe('253.85');
      expect(el.querySelector('[data-testid="payment-fx-hint"]')?.textContent).toContain(
        '1 MDL = 0.05128205 EUR (BNM, 2026-12-10)',
      );

      // Another date asks for that day's rate and follows it while the amount is untouched.
      set(el, '#payment-date-input', '2026-12-08');
      TestBed.tick();
      flushRate('2026-12-08', rate('0.05000000', '2026-12-08'));
      await fixture.whenStable();
      expect(el.querySelector<HTMLInputElement>('#payment-source-amount')!.value).toBe('247.50');

      await continueToConfirm(fixture);
      expect(el.querySelector('[data-testid="confirm-payer"]')?.textContent).toContain('247.50');
      expect(el.querySelector('[data-testid="confirm-rate"]')?.textContent).toContain('0.0500');
      expect(el.querySelector('[data-testid="fx-confirm-note"]')?.textContent).toContain(
        '247.50 EUR',
      );

      el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
      const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
      expect(req.request.body.source_amount).toEqual({ amount: '247.50', currency: 'EUR' });
      expect(req.request.body.amount).toEqual({ amount: '4950.00', currency: 'MDL' });
      req.flush(paymentResponse('p-1'), { status: 201, statusText: 'Created' });
      await fixture.whenStable();
    });

    it('keeps an amount the user typed and shows the rate it implies', async () => {
      const { fixture, el } = await openWithEur();
      flushRate('2026-12-10', rate('0.05128205'));
      await fixture.whenStable();
      set(el, '#payment-source-amount', '255.00');
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="payment-fx-hint"]')?.textContent).toContain(
        'gives 253.85 EUR',
      );

      await continueToConfirm(fixture);
      expect(el.querySelector('[data-testid="confirm-rate"]')?.textContent).toContain(
        '1 MDL = 0.0515 EUR (your bank; official 0.05128205)',
      );
    });

    it('leaves the amount empty without a rate and requires it before Continue', async () => {
      const { fixture, el } = await openWithEur();
      flushRate('2026-12-10', null);
      await fixture.whenStable();
      expect(el.querySelector<HTMLInputElement>('#payment-source-amount')!.value).toBe('');
      expect(el.querySelector('[data-testid="payment-fx-hint"]')?.textContent).toContain(
        'No official MDL/EUR rate for 2026-12-10',
      );

      await continueToConfirm(fixture);
      expect(el.querySelector('[data-testid="payment-confirm"]')).toBeNull();
      expect(el.textContent).toContain(i18n.t('paymentDialog.sourceAmountInvalid'));
      // The message is tied to its field for screen readers.
      const source = el.querySelector('#payment-source-amount')!;
      expect(source.getAttribute('aria-invalid')).toBe('true');
      expect(source.getAttribute('aria-describedby')).toContain('payment-source-amount-error');
    });
  });

  it('blocks a split that does not add up, compared without floats', async () => {
    const { fixture, el } = await open();
    set(el, '#payment-interest-input', '2900.00');
    await fixture.whenStable();
    const mismatch = el.querySelector('[data-testid="split-mismatch"]');
    expect(mismatch).not.toBeNull();
    // The sum is about both portions, so both are marked and described by it.
    for (const id of ['#payment-principal-input', '#payment-interest-input']) {
      expect(el.querySelector(id)?.getAttribute('aria-invalid')).toBe('true');
      expect(el.querySelector(id)?.getAttribute('aria-describedby')).toContain(mismatch!.id);
    }

    await continueToConfirm(fixture);
    expect(el.querySelector('[data-testid="payment-confirm"]')).toBeNull();

    // 0.1 + 0.2 is exactly 0.3 on decimal strings.
    set(el, '#payment-amount-input', '0.3');
    set(el, '#payment-principal-input', '0.1');
    set(el, '#payment-interest-input', '0.2');
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="split-ok"]')).not.toBeNull();
  });

  it('pre-fills an extra payment as all principal and keeps the schedule (UI-4)', async () => {
    const { fixture, el } = await open();
    el.querySelector<HTMLButtonElement>('[data-purpose="extra"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector<HTMLInputElement>('#payment-amount-input')!.value).toBe('');
    expect(el.querySelector<HTMLInputElement>('#payment-interest-input')!.value).toBe('0.00');

    set(el, '#payment-amount-input', '10000.00');
    await fixture.whenStable();
    expect(el.querySelector<HTMLInputElement>('#payment-principal-input')!.value).toBe('10000.00');

    await continueToConfirm(fixture);
    expect(el.querySelector('[data-testid="confirm-next-date"]')?.textContent).toContain('2027-01-05');
    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
    expect(req.request.body.purpose).toBe('extra');
    expect(req.request.body.principal_portion).toEqual({ amount: '10000.00', currency: 'MDL' });
    expect(req.request.body.interest_portion).toEqual({ amount: '0.00', currency: 'MDL' });
    req.flush(paymentResponse('p-2'));
    await Promise.resolve();
  });

  it('lets the user change an extra payment split; principal then stops following the amount', async () => {
    const { fixture, el } = await open();
    el.querySelector<HTMLButtonElement>('[data-purpose="extra"]')!.click();
    await fixture.whenStable();
    set(el, '#payment-amount-input', '10000.00');
    set(el, '#payment-principal-input', '9900.00');
    set(el, '#payment-interest-input', '100.00');
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="split-ok"]')).not.toBeNull();

    // The user owns the split now: changing the amount no longer rewrites principal.
    set(el, '#payment-amount-input', '10001.00');
    await fixture.whenStable();
    expect(el.querySelector<HTMLInputElement>('#payment-principal-input')!.value).toBe('9900.00');
    expect(el.querySelector('[data-testid="split-mismatch"]')).not.toBeNull();
    set(el, '#payment-amount-input', '10000.00');
    await fixture.whenStable();

    await continueToConfirm(fixture);
    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
    expect(req.request.body.principal_portion).toEqual({ amount: '9900.00', currency: 'MDL' });
    expect(req.request.body.interest_portion).toEqual({ amount: '100.00', currency: 'MDL' });
    req.flush(paymentResponse('p-3'));
    await Promise.resolve();
  });

  it('refuses an extra payment above the balance', async () => {
    const { fixture, el } = await open();
    el.querySelector<HTMLButtonElement>('[data-purpose="extra"]')!.click();
    await fixture.whenStable();
    set(el, '#payment-amount-input', '412300.01');
    await continueToConfirm(fixture);
    expect(el.textContent).toContain(i18n.t('paymentDialog.overpayment'));
    expect(el.querySelector('[data-testid="payment-confirm"]')).toBeNull();
  });

  describe('linked card loan (U1, mock M11)', () => {
    const CARD = 'cccccccc-0000-4000-8000-000000000009';
    const LINKED: LoanDetailResponse = {
      ...LOAN,
      linked_account_id: CARD,
      balance_source: 'linked_account',
      current_balance: { amount: '300.00', currency: 'MDL' },
      suggested_next_payment: {
        amount: { amount: '4950.00', currency: 'MDL' },
        principal_portion: { amount: '4950.00', currency: 'MDL' },
        interest_portion: { amount: '0.00', currency: 'MDL' },
      },
    };

    async function openLinked(): Promise<{ fixture: ComponentFixture<RecordPaymentDialog>; el: HTMLElement }> {
      const fixture = TestBed.createComponent(RecordPaymentDialog);
      fixture.componentRef.setInput('loan', LINKED);
      fixture.componentRef.setInput('payers', PAYERS);
      fixture.componentRef.setInput('latestPaidDate', '2026-12-05');
      fixture.componentRef.setInput('cardLabel', 'Visa Gold ·4410');
      await fixture.whenStable();
      return { fixture, el: fixture.nativeElement as HTMLElement };
    }

    it('sends the whole amount as principal into the card, even above the card debt', async () => {
      const { fixture, el } = await openLinked();
      expect(el.querySelector('#payment-principal-input')).toBeNull();
      expect(el.querySelector('#payment-interest-input')).toBeNull();
      expect(el.querySelector('[data-testid="paid-into"]')?.textContent).toContain('Visa Gold ·4410');

      // Above the card debt: a notice, not an error (`LN-26`).
      el.querySelector<HTMLButtonElement>('[data-purpose="extra"]')!.click();
      await fixture.whenStable();
      set(el, '#payment-amount-input', '500.00');
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="card-over-debt"]')?.textContent).toContain('200.00');

      await continueToConfirm(fixture);
      expect(el.querySelector('[data-testid="confirm-from-into"]')?.textContent).toContain('→ Visa Gold ·4410');
      expect(el.querySelector('[data-testid="confirm-balance-after"]')?.textContent).toContain('0.00');
      el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
      const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
      expect(req.request.body.amount).toEqual({ amount: '500.00', currency: 'MDL' });
      expect(req.request.body.principal_portion).toEqual({ amount: '500.00', currency: 'MDL' });
      expect(req.request.body.interest_portion).toEqual({ amount: '0.00', currency: 'MDL' });
      req.flush({ ...paymentResponse('p-9'), destination_account_id: CARD });
      await Promise.resolve();
    });

    it('pre-fills an installment as all principal', async () => {
      const { fixture, el } = await openLinked();
      expect(el.querySelector<HTMLInputElement>('#payment-amount-input')!.value).toBe('4950.00');
      await continueToConfirm(fixture);
      el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
      const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
      expect(req.request.body.principal_portion.amount).toBe('4950.00');
      expect(req.request.body.interest_portion.amount).toBe('0.00');
      req.flush({ ...paymentResponse('p-10'), destination_account_id: CARD });
      await Promise.resolve();
    });
  });

  it('moves between purposes with the arrow keys, one tab stop for the group', async () => {
    const { fixture, el } = await open();
    const installment = el.querySelector<HTMLButtonElement>('[data-purpose="installment"]')!;
    expect(installment.tabIndex).toBe(0);
    expect(el.querySelector<HTMLButtonElement>('[data-purpose="extra"]')!.tabIndex).toBe(-1);
    installment.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await fixture.whenStable();
    expect(el.querySelector('[data-purpose="extra"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('blocks a retry and asks for a reload when the payer account was deleted (410)', async () => {
    const { fixture, el } = await open();
    const stale = vi.fn();
    fixture.componentInstance.stale.subscribe(stale);
    await continueToConfirm(fixture);
    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`).flush(
      { type: 'urn:home-harmony:error:account_deleted', title: 'Gone', status: 410, code: 'ACCOUNT_DELETED', detail: 'raw' },
      { status: 410, statusText: 'Gone' },
    );
    await Promise.resolve();
    await fixture.whenStable();
    expect(stale).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(i18n.t('errors.ACCOUNT_DELETED'));
    expect(el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.disabled).toBe(true);
  });

  it('keeps the paid-on date inside the LN-50 window', async () => {
    const { fixture, el } = await open();
    set(el, '#payment-date-input', '2026-12-04');
    await continueToConfirm(fixture);
    expect(el.textContent).toContain(
      i18n.t('paymentDialog.dateOutOfRange', { min: '2026-12-05', max: '2026-12-11' }),
    );
    expect(el.querySelector('[data-testid="payment-confirm"]')).toBeNull();
  });

  it('reuses one idempotency key when the user retries after an error', async () => {
    const { fixture, el, recorded } = await open();
    await continueToConfirm(fixture);

    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    const first = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
    const key = first.request.body.idempotency_key;
    first.flush(null, { status: 0, statusText: 'Network error' });
    await Promise.resolve();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.NETWORK_ERROR'),
    );

    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    const retry = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
    expect(retry.request.body.idempotency_key).toBe(key);
    retry.flush(paymentResponse('p-1'), { status: 200, statusText: 'OK' });
    await vi.waitFor(() => expect(recorded).toHaveBeenCalledTimes(1));
  });

  it('shows INVALID_RESPONSE, logs the issues and does not report success when the answer does not match its schema', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture, el, recorded } = await open();
    await continueToConfirm(fixture);

    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    httpTesting
      .expectOne(`${API_URL}/loans/${LOAN_ID}/payments`)
      .flush({ id: 'p-1' }, { status: 201, statusText: 'Created' });
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    await fixture.whenStable();

    expect(String(consoleError.mock.calls[0]?.[0])).toContain('[INVALID_RESPONSE] LoanPaymentResponse');
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.INVALID_RESPONSE'),
    );
    expect(recorded).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('recomputes the date window on Continue, so a dialog opened before midnight UTC accepts the new day', async () => {
    vi.setSystemTime(new Date('2026-12-10T23:50:00Z'));
    const { fixture, el } = await open();

    // Opened on the 10th the window ends on the 11th (tomorrow, `LN-50`); after midnight it ends on
    // the 12th, and Continue must use the new end.
    vi.setSystemTime(new Date('2026-12-11T00:10:00Z'));
    set(el, '#payment-date-input', '2026-12-12');
    await fixture.whenStable();
    await continueToConfirm(fixture);

    expect(el.querySelector('[data-testid="payment-confirm"]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`);
    expect(req.request.body.paid_date).toBe('2026-12-12');
    req.flush(paymentResponse('p-4'), { status: 201, statusText: 'Created' });
    await Promise.resolve();
  });

  it('maps 422 INVALID_PAYMENT_SPLIT (retryable) and 409 LOAN_NOT_ACTIVE to their messages', async () => {
    const { fixture, el } = await open();
    await continueToConfirm(fixture);
    for (const [status, code] of [
      [422, 'INVALID_PAYMENT_SPLIT'],
      [409, 'LOAN_NOT_ACTIVE'],
    ] as const) {
      el.querySelector<HTMLButtonElement>('[data-testid="payment-record"]')!.click();
      httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/payments`).flush(
        { type: `urn:home-harmony:error:${code.toLowerCase()}`, title: 'Error', status, code, detail: 'raw' },
        { status, statusText: 'Error' },
      );
      await Promise.resolve();
      await fixture.whenStable();
      expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(i18n.t(`errors.${code}`));
    }
  });
});
