import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { TransactionResponse } from '../../models/ledger-dto';
import { DeleteTransactionDialog } from './delete-transaction-dialog';

const API_URL = 'https://api.example.test/dev';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const TARGET_TX: TransactionResponse = {
  id: 'tx-del-1',
  family_id: 'fam-1',
  recorded_by: 'm-1',
  kind: 'expense',
  amount: { amount: '142.50', currency: 'MDL' },
  destination_amount: null,
  source_account_id: 'acc-1',
  destination_account_id: null,
  category_id: 'cat-1',
  amendment_of_id: null,
  tags: [],
  description: 'Coffee shop',
  implied_rate: null,
  fx_spread: null,
  occurred_at: '2026-12-01T10:00:00Z',
  created_at: '2026-12-01T10:00:00Z',
  idempotency_key: '11111111-1111-4111-8111-111111111111',
  deleted_at: null,
};

describe('DeleteTransactionDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [DeleteTransactionDialog],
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

  it('emits deleted on 204 and signals a stale refresh on 410 TRANSACTION_DELETED / 409 TRANSACTION_ALREADY_AMENDED', async () => {
    const fixture = TestBed.createComponent(DeleteTransactionDialog);
    const spy = vi.fn();
    fixture.componentRef.instance.deleted.subscribe(spy);
    fixture.componentRef.setInput('transaction', TARGET_TX);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const btn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('deleteTxDialog.confirm'),
    )!;
    btn.click();
    await Promise.resolve();

    httpTesting.expectOne(`${API_URL}/transactions/tx-del-1`).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith({ id: 'tx-del-1', staleReason: null });

    btn.click();
    await Promise.resolve();
    httpTesting.expectOne(`${API_URL}/transactions/tx-del-1`).flush(
      {
        type: 'urn:home-harmony:error:transaction_deleted',
        title: 'Gone',
        status: 410,
        code: 'TRANSACTION_DELETED',
        detail: 'already deleted elsewhere',
      },
      { status: 410, statusText: 'Gone' },
    );
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith({ id: 'tx-del-1', staleReason: 'deleted' });

    btn.click();
    await Promise.resolve();
    httpTesting.expectOne(`${API_URL}/transactions/tx-del-1`).flush(
      {
        type: 'urn:home-harmony:error:transaction_already_amended',
        title: 'Conflict',
        status: 409,
        code: 'TRANSACTION_ALREADY_AMENDED',
        detail: 'already amended elsewhere',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith({ id: 'tx-del-1', staleReason: 'amended' });
  });

  it('displays localized 403 error without leaking raw backend detail', async () => {
    const fixture = TestBed.createComponent(DeleteTransactionDialog);
    fixture.componentRef.setInput('transaction', TARGET_TX);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const btn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === i18n.t('deleteTxDialog.confirm'),
    )!;
    btn.click();
    await Promise.resolve();

    const secretDetail = 'RAW_LEDGER_RBAC_STACK';
    httpTesting.expectOne(`${API_URL}/transactions/tx-del-1`).flush(
      {
        type: 'urn:home-harmony:error:insufficient_role',
        title: 'Forbidden',
        status: 403,
        code: 'INSUFFICIENT_ROLE',
        detail: secretDetail,
      },
      { status: 403, statusText: 'Forbidden' },
    );
    await Promise.resolve();
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.INSUFFICIENT_ROLE'),
    );
    expect(el.textContent).not.toContain(secretDetail);
  });
});
