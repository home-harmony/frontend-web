import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountResponse } from '../../models/accounts-dto';
import { DeleteAccountDialog } from './delete-account-dialog';

const API_URL = 'https://api.example.test/dev';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const TARGET_ACCOUNT: AccountResponse = {
  id: 'acc-del-1',
  family_id: 'fam-1',
  owner_member_id: 'm-1',
  name: 'MAIB Debit',
  kind: 'debit_card',
  currency: 'MDL',
  opening_balance: { amount: '100.00', currency: 'MDL' },
  current_balance: { amount: '100.00', currency: 'MDL' },
  credit_limit: null,
  last_four: '4821',
  bank_name: 'MAIB',
  color: '#2F6F4E',
  included_in_budget: true,
  created_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};

describe('DeleteAccountDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [DeleteAccountDialog],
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

  it('submits DELETE /accounts/{id} and emits deleted account id on 204', async () => {
    const fixture = TestBed.createComponent(DeleteAccountDialog);
    const deletedSpy = vi.fn();
    fixture.componentRef.instance.deleted.subscribe(deletedSpy);
    fixture.componentRef.setInput('account', TARGET_ACCOUNT);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const confirmBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('deleteAccountDialog.confirm'),
    )!;
    confirmBtn.click();
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/accounts/acc-del-1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    expect(deletedSpy).toHaveBeenCalledWith('acc-del-1');
  });

  it('displays localized 410 ACCOUNT_DELETED alert without leaking raw detail', async () => {
    const fixture = TestBed.createComponent(DeleteAccountDialog);
    fixture.componentRef.setInput('account', TARGET_ACCOUNT);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const confirmBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('deleteAccountDialog.confirm'),
    )!;
    confirmBtn.click();
    await Promise.resolve();

    const secretDetail = 'RAW_DSQL_DELETE_TRACE';
    httpTesting.expectOne(`${API_URL}/accounts/acc-del-1`).flush(
      {
        type: 'urn:home-harmony:error:account_deleted',
        title: 'Gone',
        status: 410,
        code: 'ACCOUNT_DELETED',
        detail: secretDetail,
      },
      { status: 410, statusText: 'Gone' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe(i18n.t('errors.ACCOUNT_DELETED'));
    expect(el.textContent).not.toContain(secretDetail);
  });
});
