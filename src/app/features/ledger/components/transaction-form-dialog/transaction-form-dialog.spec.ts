import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { CategoryResponse, TransactionResponse } from '../../models/ledger-dto';
import { TransactionFormDialog } from './transaction-form-dialog';

const API_URL = 'https://api.example.test/dev';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const SAMPLE_ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: 'acc-eur',
    owner_member_id: 'm-owner',
    name: 'EUR Bank',
    kind: 'bank_account',
    currency: 'EUR',
    last_four: null,
    color: '#2A628F',
    deleted_at: null,
  },
  {
    id: 'acc-mdl',
    owner_member_id: 'm-owner',
    name: 'MAIB Debit',
    kind: 'debit_card',
    currency: 'MDL',
    last_four: '4821',
    color: '#2F6F4E',
    deleted_at: null,
  },
  {
    id: 'acc-cash',
    owner_member_id: 'm-owner',
    name: 'Cash Wallet',
    kind: 'cash',
    currency: 'MDL',
    last_four: null,
    color: '#8D6E2F',
    deleted_at: null,
  },
];

const SAMPLE_CATEGORIES: readonly CategoryResponse[] = [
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
    id: 'cat-inc',
    family_id: null,
    is_system: true,
    name: 'Salary',
    kind: 'income',
    icon: null,
    color: '#15803D',
    deleted_at: null,
  },
  {
    id: 'cat-fx',
    family_id: 'fam-1',
    is_system: false,
    name: 'FX Exchange',
    kind: 'transfer',
    icon: null,
    color: '#2A628F',
    deleted_at: null,
  },
];

const ORIGINAL_EXPENSE: TransactionResponse = {
  id: 'tx-orig-1',
  family_id: 'fam-1',
  recorded_by: 'm-owner',
  kind: 'expense',
  amount: { amount: '980.00', currency: 'MDL' },
  destination_amount: null,
  source_account_id: 'acc-mdl',
  destination_account_id: null,
  category_id: 'cat-exp',
  amendment_of_id: null,
  tags: ['utility'],
  description: 'Electric bill typo',
  implied_rate: null,
  fx_spread: null,
  occurred_at: '2026-11-25T10:30:00Z',
  created_at: '2026-11-25T10:30:00Z',
  idempotency_key: '11111111-1111-4111-8111-111111111111',
  deleted_at: null,
};

describe('TransactionFormDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [TransactionFormDialog],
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

  it('validates positive decimals and reuses idempotency_key on retry of failed POST /transactions', async () => {
    const fixture = TestBed.createComponent(TransactionFormDialog);
    const recordedSpy = vi.fn();
    fixture.componentRef.instance.recorded.subscribe(recordedSpy);
    fixture.componentRef.setInput('accounts', SAMPLE_ACCOUNTS);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('activeMemberId', 'm-owner');
    fixture.componentRef.setInput('canRecordAny', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const amountInput = el.querySelector<HTMLInputElement>('#tx-amount-input')!;
    amountInput.value = '0.00';
    amountInput.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    httpTesting.expectNone(`${API_URL}/transactions`);
    expect(el.textContent).toContain(i18n.t('txDialog.amountInvalid'));

    amountInput.value = '125.50';
    amountInput.dispatchEvent(new Event('input'));
    const descInput = el.querySelector<HTMLInputElement>('#tx-description-input')!;
    descInput.value = 'Supermarket';
    descInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    // First submit fails with 500.
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();
    const req1 = httpTesting.expectOne(`${API_URL}/transactions`);
    const firstKey = req1.request.body.idempotency_key as string;
    expect(firstKey).toBeTruthy();
    expect(req1.request.body.category_id).toBe('cat-exp');
    req1.flush(
      {
        type: 'urn:home-harmony:error:internal_error',
        title: 'Internal Error',
        status: 500,
        code: 'INTERNAL_ERROR',
        detail: 'SECRET_PG_FAILURE',
      },
      { status: 500, statusText: 'Error' },
    );
    await Promise.resolve();
    await fixture.whenStable();
    expect(el.textContent).not.toContain('SECRET_PG_FAILURE');

    // Immediate retry reuses exact same idempotency_key.
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();
    const req2 = httpTesting.expectOne(`${API_URL}/transactions`);
    expect(req2.request.body.idempotency_key).toBe(firstKey);
    req2.flush(ORIGINAL_EXPENSE, { status: 201, statusText: 'Created' });
    await Promise.resolve();
    expect(recordedSpy).toHaveBeenCalledWith(ORIGINAL_EXPENSE);
  });

  it('activates dual-amount FX mode on cross-currency Transfer and restricts CashWithdrawal accounts', async () => {
    const fixture = TestBed.createComponent(TransactionFormDialog);
    fixture.componentRef.setInput('accounts', SAMPLE_ACCOUNTS);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('activeMemberId', 'm-owner');
    fixture.componentRef.setInput('canRecordAny', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-tx-kind="transfer"]')!.click();
    await fixture.whenStable();

    // EUR Bank -> MAIB Debit (MDL) triggers dual-amount mode.
    expect(el.querySelector('[data-testid="cross-currency-notice"]')).not.toBeNull();
    const amountInput = el.querySelector<HTMLInputElement>('#tx-amount-input')!;
    const destAmountInput = el.querySelector<HTMLInputElement>('#tx-dest-amount-input')!;
    amountInput.value = '1000.00';
    amountInput.dispatchEvent(new Event('input'));
    destAmountInput.value = '19150.00';
    destAmountInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();
    const txReq = httpTesting.expectOne(`${API_URL}/transactions`);
    expect(txReq.request.body.kind).toBe('transfer');
    expect(txReq.request.body.amount).toEqual({ amount: '1000.00', currency: 'EUR' });
    expect(txReq.request.body.destination_amount).toEqual({
      amount: '19150.00',
      currency: 'MDL',
    });
    txReq.flush(ORIGINAL_EXPENSE);
    await Promise.resolve();

    // Cash Withdrawal enforces Non-Cash source and Cash destination.
    el.querySelector<HTMLButtonElement>('[data-tx-kind="cash_withdrawal"]')!.click();
    await fixture.whenStable();
    const dstOptions = Array.from(
      el.querySelectorAll<HTMLOptionElement>('#tx-destination-account option'),
    ).map((o) => o.value);
    expect(dstOptions).toEqual(['', 'acc-cash']);
  });

  it('submits POST /transactions/{id}/amend in Amend mode (never PUT) and maps 409 conflict safely', async () => {
    const fixture = TestBed.createComponent(TransactionFormDialog);
    const amendedSpy = vi.fn();
    fixture.componentRef.instance.amended.subscribe(amendedSpy);
    fixture.componentRef.setInput('original', ORIGINAL_EXPENSE);
    fixture.componentRef.setInput('accounts', SAMPLE_ACCOUNTS);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('activeMemberId', 'm-owner');
    fixture.componentRef.setInput('canRecordAny', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="amend-immutable-notice"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="original-entry-card"]')).not.toBeNull();

    const amountInput = el.querySelector<HTMLInputElement>('#tx-amount-input')!;
    amountInput.value = '840.00';
    amountInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const amendReq = httpTesting.expectOne(`${API_URL}/transactions/tx-orig-1/amend`);
    expect(amendReq.request.method).toBe('POST');
    expect(amendReq.request.body.amount).toEqual({ amount: '840.00', currency: 'MDL' });

    const secretDetail = 'RAW_IDEMPOTENCY_HASH_CONFLICT';
    amendReq.flush(
      {
        type: 'urn:home-harmony:error:idempotency_conflict',
        title: 'Conflict',
        status: 409,
        code: 'IDEMPOTENCY_CONFLICT',
        detail: secretDetail,
      },
      { status: 409, statusText: 'Conflict' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.IDEMPOTENCY_CONFLICT'),
    );
    expect(el.textContent).not.toContain(secretDetail);
  });

  it('keeps typed values when lookups arrive late and shows the pre-selected options in the selects', async () => {
    const fixture = TestBed.createComponent(TransactionFormDialog);
    fixture.componentRef.setInput('accounts', []);
    fixture.componentRef.setInput('categories', []);
    fixture.componentRef.setInput('activeMemberId', 'm-owner');
    fixture.componentRef.setInput('canRecordAny', true);
    fixture.componentRef.setInput('defaultAccountId', 'acc-mdl');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const keyBefore = el.querySelector('[data-testid="tx-idempotency-key"]')!.textContent;
    const amountInput = el.querySelector<HTMLInputElement>('#tx-amount-input')!;
    amountInput.value = '42.00';
    amountInput.dispatchEvent(new Event('input'));
    const descInput = el.querySelector<HTMLInputElement>('#tx-description-input')!;
    descInput.value = 'Typed before lookups';
    descInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    fixture.componentRef.setInput('accounts', SAMPLE_ACCOUNTS);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    await fixture.whenStable();

    expect(el.querySelector<HTMLInputElement>('#tx-amount-input')!.value).toBe('42.00');
    expect(el.querySelector<HTMLInputElement>('#tx-description-input')!.value).toBe(
      'Typed before lookups',
    );
    expect(el.querySelector('[data-testid="tx-idempotency-key"]')!.textContent).toBe(keyBefore);
    expect(el.querySelector<HTMLSelectElement>('#tx-source-account')!.value).toBe('acc-mdl');
    expect(el.querySelector<HTMLSelectElement>('#tx-category-select')!.value).toBe('cat-exp');

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();
    const req = httpTesting.expectOne(`${API_URL}/transactions`);
    expect(req.request.body.source_account_id).toBe('acc-mdl');
    expect(req.request.body.category_id).toBe('cat-exp');
    expect(req.request.body.amount).toEqual({ amount: '42.00', currency: 'MDL' });
    req.flush(ORIGINAL_EXPENSE, { status: 201, statusText: 'Created' });
    await Promise.resolve();
  });

  it('blocks submit with a validation error when the date is cleared instead of using "now"', async () => {
    const fixture = TestBed.createComponent(TransactionFormDialog);
    fixture.componentRef.setInput('original', ORIGINAL_EXPENSE);
    fixture.componentRef.setInput('accounts', SAMPLE_ACCOUNTS);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('activeMemberId', 'm-owner');
    fixture.componentRef.setInput('canRecordAny', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const dateInput = el.querySelector<HTMLInputElement>('#tx-occurred-at-input')!;
    dateInput.value = '';
    dateInput.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    httpTesting.expectNone(`${API_URL}/transactions/tx-orig-1/amend`);
    expect(el.textContent).toContain(i18n.t('txDialog.occurredAtInvalid'));
  });

  it('keeps the exact original occurred_at when the date is untouched and emits stale on TRANSACTION_ALREADY_AMENDED', async () => {
    const original: TransactionResponse = {
      ...ORIGINAL_EXPENSE,
      occurred_at: '2026-11-25T10:30:45.123456Z',
    };
    const fixture = TestBed.createComponent(TransactionFormDialog);
    const staleSpy = vi.fn();
    fixture.componentRef.instance.stale.subscribe(staleSpy);
    fixture.componentRef.setInput('original', original);
    fixture.componentRef.setInput('accounts', SAMPLE_ACCOUNTS);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('activeMemberId', 'm-owner');
    fixture.componentRef.setInput('canRecordAny', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLSelectElement>('#tx-source-account')!.value).toBe('acc-mdl');
    expect(el.querySelector<HTMLSelectElement>('#tx-category-select')!.value).toBe('cat-exp');
    expect(el.querySelector<HTMLInputElement>('#tx-occurred-at-input')!.value).toBe(
      '2026-11-25T10:30:45',
    );

    const amountInput = el.querySelector<HTMLInputElement>('#tx-amount-input')!;
    amountInput.value = '990.00';
    amountInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const amendReq = httpTesting.expectOne(`${API_URL}/transactions/tx-orig-1/amend`);
    expect(amendReq.request.body.occurred_at).toBe('2026-11-25T10:30:45.123456Z');
    amendReq.flush(
      {
        type: 'urn:home-harmony:error:transaction_already_amended',
        title: 'Conflict',
        status: 409,
        code: 'TRANSACTION_ALREADY_AMENDED',
        detail: 'already amended',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    expect(staleSpy).toHaveBeenCalledWith('amended');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
