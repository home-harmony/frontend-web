import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type {
  RecurringPaymentRecordResponse,
  RecurringPaymentResponse,
} from '../../models/recurring-dto';
import { RecordRecurringDialog } from './record-recurring-dialog';

const API_URL = 'https://api.example.test/dev';
const ITEM_ID = 'dddddddd-0000-4000-8000-000000000001';

const ITEM: RecurringPaymentResponse = {
  id: ITEM_ID,
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Electricity',
  kind: 'utility',
  amount: { amount: '450.00', currency: 'MDL' },
  is_variable_amount: true,
  frequency: 'monthly',
  frequency_config: { due_day: 15 },
  next_due_date: '2026-12-15',
  monthly_share: { amount: '450.00', currency: 'MDL' },
  payment_account_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  category_id: 'bbbbbbbb-0000-4000-8000-000000000001',
  linked_loan_id: null,
  is_active: true,
  notes: null,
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

describe('RecordRecurringDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [RecordRecurringDialog],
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

  async function openDialog() {
    const fixture = TestBed.createComponent(RecordRecurringDialog);
    fixture.componentRef.setInput('item', ITEM);
    fixture.componentRef.setInput('accountLabel', 'MAIB Debit ·4821');
    fixture.componentRef.setInput('categoryLabel', 'Utilities');
    await fixture.whenStable();
    return fixture;
  }

  it('pre-fills planned amount, posts with idempotency_key, and reuses key on retry', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;
    const recorded: RecurringPaymentRecordResponse[] = [];
    fixture.componentInstance.recorded.subscribe((v) => recorded.push(v));

    const amountInput = el.querySelector<HTMLInputElement>('#record-actual-amount-input')!;
    expect(amountInput.value).toBe('450.00');
    amountInput.value = '463.20';
    amountInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const first = httpTesting.expectOne(`${API_URL}/recurring/${ITEM_ID}/records`);
    const firstKey = (first.request.body as { idempotency_key: string }).idempotency_key;
    expect(firstKey).toMatch(/^[0-9a-f-]{36}$/i);
    first.flush(
      {
        type: 'urn:home-harmony:error:internal_error',
        title: 'Server Error',
        status: 500,
        detail: 'transient failure',
        code: 'INTERNAL_ERROR',
      },
      { status: 500, statusText: 'Error' },
    );
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();
    const retry = httpTesting.expectOne(`${API_URL}/recurring/${ITEM_ID}/records`);
    expect((retry.request.body as { idempotency_key: string }).idempotency_key).toBe(firstKey);
    retry.flush({
      id: 'rec-1',
      recurring_payment_id: ITEM_ID,
      actual_amount: { amount: '463.20', currency: 'MDL' },
      paid_date: '2026-12-16',
      payment_account_id: ITEM.payment_account_id,
      category_id: ITEM.category_id,
      recorded_by: 'm-1',
      prev_next_due_date: '2026-12-15',
      ledger_status: 'pending',
      linked_transaction_id: null,
      reversed_at: null,
      reversed_by: null,
      reversal_transaction_id: null,
      idempotency_key: firstKey,
      created_at: '2026-12-16T09:00:00Z',
    });
    await fixture.whenStable();
    expect(recorded.length).toBe(1);
  });

  it('emits stale and localizes error without detail leak on 409 RECURRING_PAYMENT_INACTIVE', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;
    const staleEvents: number[] = [];
    fixture.componentInstance.stale.subscribe(() => staleEvents.push(1));
    const secret = 'internal state secret';

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/recurring/${ITEM_ID}/records`);
    req.flush(
      {
        type: 'urn:home-harmony:error:recurring_payment_inactive',
        title: 'Conflict',
        status: 409,
        detail: secret,
        code: 'RECURRING_PAYMENT_INACTIVE',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();

    expect(staleEvents.length).toBe(1);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      i18n.t('errors.RECURRING_PAYMENT_INACTIVE'),
    );
    expect(el.querySelector('[role="alert"]')?.textContent).not.toContain(secret);
  });
});
