import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { LoanResponse } from '../../models/debt-dto';
import { LinkCardDialog } from './link-card-dialog';

const API_URL = 'https://api.example.test/dev';
const LOAN_ID = 'bbbbbbbb-0000-4000-8000-000000000001';
const CARD_A = 'cccccccc-0000-4000-8000-000000000003';
const CARD_B = 'cccccccc-0000-4000-8000-000000000004';
const LINK_URL = `${API_URL}/loans/${LOAN_ID}/link`;

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const LOAN: LoanResponse = {
  id: LOAN_ID,
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Visa Gold debt',
  lender: null,
  loan_kind_id: 'aaaaaaaa-0000-4000-8000-000000000009',
  loan_kind_name: 'Credit Card',
  principal: { amount: '30000.00', currency: 'MDL' },
  current_balance: { amount: '1840.25', currency: 'MDL' },
  annual_interest_rate_percent: '0',
  monthly_payment: { amount: '1500.00', currency: 'MDL' },
  next_payment_date: '2027-01-05',
  payment_due_day: 5,
  opened_date: '2024-03-05',
  expected_payoff_date: null,
  status: 'active',
  linked_account_id: null,
  balance_source: 'manual',
  linked_insurance_count: 0,
  created_at: '2024-03-05T00:00:00Z',
  deleted_at: null,
};

function card(id: string, name: string, lastFour: string): AccountLookupItem {
  return {
    id,
    owner_member_id: 'm-1',
    name,
    kind: 'credit_card',
    currency: 'MDL',
    last_four: lastFour,
    color: null,
    deleted_at: null,
  };
}

const CARDS = [card(CARD_A, 'Visa Gold', '4410'), card(CARD_B, 'Mastercard', '7731')];

function problem(status: number, code: string): object {
  return { type: 'about:blank', title: code, status, code, detail: 'raw' };
}

describe('LinkCardDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LinkCardDialog],
      providers: [
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([problemDetailsInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  async function open(
    cards: readonly AccountLookupItem[] = CARDS,
  ): Promise<{ fixture: ComponentFixture<LinkCardDialog>; el: HTMLElement }> {
    const fixture = TestBed.createComponent(LinkCardDialog);
    fixture.componentRef.setInput('loan', LOAN);
    fixture.componentRef.setInput('cards', cards);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function optionIds(el: HTMLElement): string[] {
    return [...el.querySelectorAll<HTMLOptionElement>('#link-card-select option')].map(
      (option) => option.value,
    );
  }

  async function confirmAndRefuse(
    fixture: ComponentFixture<LinkCardDialog>,
    status: number,
    code: string,
  ): Promise<void> {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="confirm-link"]')!.click();
    httpTesting.expectOne(LINK_URL).flush(problem(status, code), { status, statusText: code });
    await vi.waitFor(() => expect(el.querySelector('[role="alert"]')).not.toBeNull());
    await fixture.whenStable();
  }

  it('links the card the user picked and hands back the linked loan', async () => {
    const { fixture, el } = await open();
    const linked = vi.fn();
    fixture.componentInstance.linked.subscribe(linked);
    expect(optionIds(el)).toEqual([CARD_A, CARD_B]);

    const select = el.querySelector<HTMLSelectElement>('#link-card-select')!;
    select.value = CARD_B;
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="confirm-link"]')!.click();

    const req = httpTesting.expectOne(LINK_URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ account_id: CARD_B });
    const answer: LoanResponse = {
      ...LOAN,
      linked_account_id: CARD_B,
      balance_source: 'linked_account',
    };
    req.flush(answer);
    await vi.waitFor(() => expect(linked).toHaveBeenCalledWith(answer));
  });

  it('drops a card the server refuses and lets the user pick another (ACCOUNT_ALREADY_LINKED)', async () => {
    const { fixture, el } = await open();
    const stale = vi.fn();
    fixture.componentInstance.stale.subscribe(stale);

    await confirmAndRefuse(fixture, 409, 'ACCOUNT_ALREADY_LINKED');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      i18n.t('errors.ACCOUNT_ALREADY_LINKED'),
    );
    expect(el.textContent).not.toContain('raw');
    expect(optionIds(el)).toEqual([CARD_B]);
    expect(el.querySelector<HTMLButtonElement>('[data-testid="confirm-link"]')!.disabled).toBe(
      false,
    );
    expect(stale).not.toHaveBeenCalled();
  });

  it('blocks a retry and asks for a reload when the loan changed (LOAN_ALREADY_LINKED)', async () => {
    const { fixture, el } = await open();
    const stale = vi.fn();
    fixture.componentInstance.stale.subscribe(stale);

    await confirmAndRefuse(fixture, 409, 'LOAN_ALREADY_LINKED');
    expect(stale).toHaveBeenCalledTimes(1);
    expect(optionIds(el)).toEqual([CARD_A, CARD_B]);
    expect(el.querySelector<HTMLButtonElement>('[data-testid="confirm-link"]')!.disabled).toBe(
      true,
    );
  });

  it('points to the accounts page when no card can be linked', async () => {
    const { el } = await open([]);
    expect(el.querySelector('[data-testid="no-linkable-card"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="go-to-accounts"]')?.getAttribute('href')).toBe(
      '/workspace/accounts',
    );
    expect(el.querySelector('[data-testid="confirm-link"]')).toBeNull();
  });
});
