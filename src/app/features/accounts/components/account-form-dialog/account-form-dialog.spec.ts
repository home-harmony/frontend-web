import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { MemberLookupItem } from '../../../../shared/models/member-lookup';
import type { AccountResponse } from '../../models/accounts-dto';
import { AccountFormDialog } from './account-form-dialog';

const API_URL = 'https://api.example.test/dev';
const FAMILY_1 = '11111111-1111-4111-8111-111111111111';
const MEMBER_OWNER = '22222222-2222-4222-8222-222222222222';
const MEMBER_SPOUSE = '33333333-3333-4333-8333-333333333333';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const SAMPLE_MEMBERS: readonly MemberLookupItem[] = [
  { id: MEMBER_OWNER, display_name: 'Dmitri A.', role: 'owner' },
  { id: MEMBER_SPOUSE, display_name: 'Elena A.', role: 'member' },
];

const EXISTING_ACCOUNT: AccountResponse = {
  id: 'acc-1',
  family_id: FAMILY_1,
  owner_member_id: MEMBER_SPOUSE,
  name: 'Victoriabank Credit',
  kind: 'credit_card',
  currency: 'MDL',
  opening_balance: { amount: '0.00', currency: 'MDL' },
  current_balance: { amount: '-4250.00', currency: 'MDL' },
  credit_limit: { amount: '20000.00', currency: 'MDL' },
  last_four: '9034',
  bank_name: 'Victoriabank',
  color: '#B84A39',
  included_in_budget: true,
  created_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};

describe('AccountFormDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AccountFormDialog],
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

  it('toggles credit_limit and last_four dynamically by kind and creates account with owner assignment for Owner', async () => {
    const fixture = TestBed.createComponent(AccountFormDialog);
    const savedSpy = vi.fn();
    fixture.componentRef.instance.saved.subscribe(savedSpy);
    fixture.componentRef.setInput('defaultCurrency', 'MDL');
    fixture.componentRef.setInput('members', SAMPLE_MEMBERS);
    fixture.componentRef.setInput('canAssignOwner', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#account-credit-limit-input')).toBeNull();
    expect(el.querySelector('#account-last-four-input')).not.toBeNull();

    // Switch to Cash: hides credit_limit and last_four.
    el.querySelector<HTMLButtonElement>('[data-account-kind="cash"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('#account-credit-limit-input')).toBeNull();
    expect(el.querySelector('#account-last-four-input')).toBeNull();
    expect(el.querySelector('[data-testid="cash-no-digits-hint"]')).not.toBeNull();

    // Switch to Credit Card: reveals both credit_limit and last_four.
    el.querySelector<HTMLButtonElement>('[data-account-kind="credit_card"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('#account-credit-limit-input')).not.toBeNull();

    const nameInput = el.querySelector<HTMLInputElement>('#account-name-input')!;
    nameInput.value = 'Travel Visa';
    nameInput.dispatchEvent(new Event('input'));

    const creditInput = el.querySelector<HTMLInputElement>('#account-credit-limit-input')!;
    creditInput.value = '25000.00';
    creditInput.dispatchEvent(new Event('input'));

    const ownerSelect = el.querySelector<HTMLSelectElement>('#account-owner-select')!;
    ownerSelect.value = MEMBER_SPOUSE;
    // Browsers fire `input` and then `change` on a select; signal forms bind to `input`.
    ownerSelect.dispatchEvent(new Event('input'));
    ownerSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/accounts`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Travel Visa',
      kind: 'credit_card',
      currency: 'MDL',
      opening_balance: '0.00',
      credit_limit: '25000.00',
      last_four: null,
      bank_name: null,
      color: null,
      included_in_budget: true,
      owner_member_id: MEMBER_SPOUSE,
    });

    req.flush(EXISTING_ACCOUNT, { status: 201, statusText: 'Created' });
    await Promise.resolve();
    expect(savedSpy).toHaveBeenCalledWith(EXISTING_ACCOUNT);
  });

  it('locks kind, currency, and opening_balance in edit mode and hides owner assignment for non-Owner', async () => {
    const fixture = TestBed.createComponent(AccountFormDialog);
    fixture.componentRef.setInput('account', EXISTING_ACCOUNT);
    fixture.componentRef.setInput('members', SAMPLE_MEMBERS);
    fixture.componentRef.setInput('canAssignOwner', false);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#account-owner-select')).toBeNull();
    expect(el.querySelector('[data-testid="locked-kind"]')?.textContent?.trim()).toBe('Credit Card');
    expect(el.querySelector('[data-testid="locked-currency"]')?.textContent?.trim()).toBe('MDL');
    expect(el.querySelector('[data-testid="locked-opening"]')?.textContent?.trim()).toBe('0.00');

    const nameInput = el.querySelector<HTMLInputElement>('#account-name-input')!;
    nameInput.value = 'Updated Visa';
    nameInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/accounts/acc-1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      name: 'Updated Visa',
      credit_limit: '20000.00',
      last_four: '9034',
      bank_name: 'Victoriabank',
      color: '#B84A39',
      included_in_budget: true,
    });
    req.flush({ ...EXISTING_ACCOUNT, name: 'Updated Visa' });
    await Promise.resolve();
  });

  it('maps 422 / 403 RFC 9457 error responses without leaking raw backend detail', async () => {
    const fixture = TestBed.createComponent(AccountFormDialog);
    fixture.componentRef.setInput('defaultCurrency', 'MDL');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const nameInput = el.querySelector<HTMLInputElement>('#account-name-input')!;
    nameInput.value = 'Checking';
    nameInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const secretDetail = 'RAW_SQL_ACCOUNT_CONSTRAINT_LEAK';
    httpTesting.expectOne(`${API_URL}/accounts`).flush(
      {
        type: 'urn:home-harmony:error:credit_limit_not_allowed',
        title: 'Unprocessable Entity',
        status: 422,
        code: 'CREDIT_LIMIT_NOT_ALLOWED',
        detail: secretDetail,
      },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe(i18n.t('errors.CREDIT_LIMIT_NOT_ALLOWED'));
    expect(el.textContent).not.toContain(secretDetail);
  });
});
