import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { RecurringPaymentResponse } from '../../models/recurring-dto';
import { DeleteRecurringDialog } from './delete-recurring-dialog';

const API_URL = 'https://api.example.test/dev';
const ITEM_ID = 'dddddddd-0000-4000-8000-000000000001';

const ITEM: RecurringPaymentResponse = {
  id: ITEM_ID,
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Electricity',
  kind: 'utility',
  amount: { amount: '450.00', currency: 'MDL' },
  is_variable_amount: false,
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

describe('DeleteRecurringDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [DeleteRecurringDialog],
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

  it('calls DELETE /recurring/{id} and emits deleted id', async () => {
    const fixture = TestBed.createComponent(DeleteRecurringDialog);
    fixture.componentRef.setInput('item', ITEM);
    await fixture.whenStable();

    const deletedIds: string[] = [];
    fixture.componentInstance.deleted.subscribe((id) => deletedIds.push(id));

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-testid="confirm-delete-recurring"]')!
      .click();
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/recurring/${ITEM_ID}`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(deletedIds).toEqual([ITEM_ID]);
  });

  it('localizes server errors without leaking raw detail', async () => {
    const fixture = TestBed.createComponent(DeleteRecurringDialog);
    fixture.componentRef.setInput('item', ITEM);
    await fixture.whenStable();
    const secret = 'db trace raw detail';

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-testid="confirm-delete-recurring"]')!
      .click();
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/recurring/${ITEM_ID}`);
    req.flush(
      {
        type: 'urn:home-harmony:error:insufficient_role',
        title: 'Forbidden',
        status: 403,
        detail: secret,
        code: 'INSUFFICIENT_ROLE',
      },
      { status: 403, statusText: 'Forbidden' },
    );
    await fixture.whenStable();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(i18n.t('errors.INSUFFICIENT_ROLE'));
    expect(alert?.textContent).not.toContain(secret);
  });
});
