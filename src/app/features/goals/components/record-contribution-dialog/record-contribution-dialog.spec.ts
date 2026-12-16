import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { GoalContributionResponse, GoalResponse } from '../../models/goals-dto';
import { RecordContributionDialog } from './record-contribution-dialog';

const API_URL = 'https://api.example.test/dev';
const GOAL_ID = 'eeeeeeee-0000-4000-8000-000000000001';
const ACC_CHILD = 'aaaaaaaa-0000-4000-8000-000000000001';
const ACC_GOAL = 'aaaaaaaa-0000-4000-8000-000000000002';

const GOAL: GoalResponse = {
  id: GOAL_ID,
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Summer Trip',
  target_amount: { amount: '1200.00', currency: 'EUR' },
  target_date: '2027-06-01',
  linked_account_id: ACC_GOAL,
  color: '#1A5F3E',
  icon: 'plane',
  status: 'in_progress',
  current_saved: { amount: '200.00', currency: 'EUR' },
  progress_percent: '16.67',
  pace: 'on_track',
  required_monthly_contribution: { amount: '200.00', currency: 'EUR' },
  created_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};

const SOURCE_ACCOUNTS: readonly AccountLookupItem[] = [
  {
    id: ACC_CHILD,
    owner_member_id: 'm-child',
    name: 'Child EUR Wallet',
    kind: 'cash',
    currency: 'EUR',
    last_four: null,
    color: null,
    deleted_at: null,
  },
];

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

describe('RecordContributionDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [RecordContributionDialog],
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
    const fixture = TestBed.createComponent(RecordContributionDialog);
    fixture.componentRef.setInput('goal', GOAL);
    fixture.componentRef.setInput('sourceAccounts', SOURCE_ACCOUNTS);
    fixture.componentRef.setInput('destinationAccountLabel', 'EUR Vault');
    await fixture.whenStable();
    return fixture;
  }

  it('switches between bookkeeping and transfer hint, reuses idempotency key on retry, and emits recorded', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;
    const recorded: GoalContributionResponse[] = [];
    fixture.componentInstance.recorded.subscribe((v) => recorded.push(v));

    expect(el.querySelector('[data-testid="contribution-ledger-hint"]')?.textContent).toContain(
      i18n.t('goalContribute.sourceAccountBookkeepingHint'),
    );

    const amtInput = el.querySelector<HTMLInputElement>('#contribution-amount-input')!;
    amtInput.value = '150.00';
    amtInput.dispatchEvent(new Event('input'));
    amtInput.dispatchEvent(new Event('change'));

    const srcSelect = el.querySelector<HTMLSelectElement>('#contribution-source-select')!;
    srcSelect.value = ACC_CHILD;
    srcSelect.dispatchEvent(new Event('input'));
    srcSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(el.querySelector('[data-testid="contribution-ledger-hint"]')?.textContent).toContain(
      'EUR Vault',
    );

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const first = httpTesting.expectOne(`${API_URL}/goals/${GOAL_ID}/contributions`);
    const firstKey = (first.request.body as { idempotency_key: string }).idempotency_key;
    expect(firstKey).toMatch(/^[0-9a-f-]{36}$/i);
    first.flush(
      {
        type: 'urn:home-harmony:error:internal_error',
        title: 'Error',
        status: 500,
        detail: 'retryable',
        code: 'INTERNAL_ERROR',
      },
      { status: 500, statusText: 'Error' },
    );
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();
    const retry = httpTesting.expectOne(`${API_URL}/goals/${GOAL_ID}/contributions`);
    expect((retry.request.body as { idempotency_key: string }).idempotency_key).toBe(firstKey);
    retry.flush({
      id: 'c-1',
      goal_id: GOAL_ID,
      amount: { amount: '150.00', currency: 'EUR' },
      contributed_date: '2026-12-16',
      source_account_id: ACC_CHILD,
      destination_account_id: ACC_GOAL,
      recorded_by: 'm-child',
      note: null,
      ledger_status: 'pending',
      linked_transaction_id: null,
      reversed_at: null,
      reversed_by: null,
      reversal_transaction_id: null,
      idempotency_key: firstKey,
      created_at: '2026-12-16T10:00:00Z',
    });
    await fixture.whenStable();
    expect(recorded.length).toBe(1);
  });

  it('emits stale and localizes 409 GOAL_NOT_ACTIVE without leaking raw detail', async () => {
    const fixture = await openDialog();
    const el = fixture.nativeElement as HTMLElement;
    const staleEvents: number[] = [];
    fixture.componentInstance.stale.subscribe(() => staleEvents.push(1));
    const secret = 'internal sql leak';

    const amtInput = el.querySelector<HTMLInputElement>('#contribution-amount-input')!;
    amtInput.value = '50.00';
    amtInput.dispatchEvent(new Event('input'));
    amtInput.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const req = httpTesting.expectOne(`${API_URL}/goals/${GOAL_ID}/contributions`);
    req.flush(
      {
        type: 'urn:home-harmony:error:goal_not_active',
        title: 'Conflict',
        status: 409,
        detail: secret,
        code: 'GOAL_NOT_ACTIVE',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();

    expect(staleEvents.length).toBe(1);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(i18n.t('errors.GOAL_NOT_ACTIVE'));
    expect(el.querySelector('[role="alert"]')?.textContent).not.toContain(secret);
  });
});
