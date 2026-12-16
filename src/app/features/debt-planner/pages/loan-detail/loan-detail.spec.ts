import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { familyHeaderInterceptor } from '../../../../core/http/interceptors/family-header';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { RecurringLookupItem } from '../../../../shared/models/recurring-lookup';
import type {
  LoanDetailResponse,
  LoanKindResponse,
  LoanPaymentResponse,
  LoanResponse,
} from '../../models/debt-dto';
import { LoanDetail } from './loan-detail';

const API_URL = 'https://api.example.test/dev';
const FAMILY_ID = '11111111-1111-4111-8111-111111111111';
const LOAN_ID = 'bbbbbbbb-0000-4000-8000-000000000001';
const KIND_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const ACC_MINE = 'cccccccc-0000-4000-8000-000000000001';
const ACC_OTHER = 'cccccccc-0000-4000-8000-000000000002';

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
  family_id: FAMILY_ID,
  name: 'Apartment mortgage',
  lender: 'MAIB',
  loan_kind_id: KIND_ID,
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

function payment(
  id: string,
  paidDate: string,
  sourceAccountId: string,
  extra: Partial<LoanPaymentResponse> = {},
): LoanPaymentResponse {
  return {
    id,
    loan_id: LOAN_ID,
    paid_date: paidDate,
    amount: { amount: '4950.00', currency: 'MDL' },
    principal_portion: { amount: '2015.36', currency: 'MDL' },
    interest_portion: { amount: '2934.64', currency: 'MDL' },
    remaining_balance: { amount: '412300.00', currency: 'MDL' },
    source_account_id: sourceAccountId,
    destination_account_id: null,
    source_amount: null,
    recorded_by: 'm-1',
    purpose: 'installment',
    ledger_status: 'ledgerized',
    linked_transaction_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_transaction_id: null,
    idempotency_key: '00000000-0000-4000-8000-000000000000',
    created_at: `${paidDate}T00:00:00Z`,
    ...extra,
  };
}

// Newest first, as the API answers (`paid_date DESC`): the newest row is reversed already.
const PAYMENTS: readonly LoanPaymentResponse[] = [
  payment('p-4', '2026-12-06', ACC_OTHER, {
    reversed_at: '2026-12-07T08:00:00Z',
    reversed_by: 'm-1',
  }),
  payment('p-3', '2026-12-05', ACC_MINE, { ledger_status: 'pending' }),
  payment('p-2', '2026-11-05', ACC_MINE, { ledger_status: 'failed' }),
];

const ACCOUNTS: readonly AccountLookupItem[] = [
  { id: ACC_MINE, owner_member_id: 'm-1', name: 'MAIB Debit', kind: 'debit_card', currency: 'MDL', last_four: '4821', color: null, deleted_at: null },
  { id: ACC_OTHER, owner_member_id: 'm-2', name: 'Spouse card', kind: 'debit_card', currency: 'MDL', last_four: null, color: null, deleted_at: null },
];

const MORTGAGE_KIND: LoanKindResponse = {
  id: KIND_ID,
  family_id: null,
  is_system: true,
  code: 'mortgage',
  name: 'Mortgage',
  deleted_at: null,
};

// Card linking (U1): a credit-card loan and two cards, one already used by another loan.
const CARD_KIND_ID = 'aaaaaaaa-0000-4000-8000-000000000009';
const CARD_KIND: LoanKindResponse = {
  id: CARD_KIND_ID,
  family_id: null,
  is_system: true,
  code: 'credit_card',
  name: 'Credit Card',
  deleted_at: null,
};
const CARD_FREE = 'cccccccc-0000-4000-8000-000000000003';
const CARD_TAKEN = 'cccccccc-0000-4000-8000-000000000004';
const CARD_ACCOUNTS: readonly AccountLookupItem[] = [
  ...ACCOUNTS,
  { id: CARD_FREE, owner_member_id: 'm-1', name: 'Visa Gold', kind: 'credit_card', currency: 'MDL', last_four: '4410', color: null, deleted_at: null },
  { id: CARD_TAKEN, owner_member_id: 'm-1', name: 'Mastercard', kind: 'credit_card', currency: 'MDL', last_four: '7702', color: null, deleted_at: null },
];
const CARD_LOAN: LoanDetailResponse = {
  ...LOAN,
  name: 'Visa Gold debt',
  loan_kind_id: CARD_KIND_ID,
  loan_kind_name: 'Credit Card',
};
const OTHER_LOAN: LoanResponse = {
  ...LOAN,
  id: 'bbbbbbbb-0000-4000-8000-000000000002',
  linked_account_id: CARD_TAKEN,
  balance_source: 'linked_account',
};

describe('LoanDetail', () => {
  let httpTesting: HttpTestingController;
  let store: WorkspaceStore;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'workspace/loans', component: LoanDetail },
          { path: 'workspace/loans/:loanId', component: LoanDetail },
        ]),
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([familyHeaderInterceptor, problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    store = TestBed.inject(WorkspaceStore);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  async function seed(role: Role, permissions: readonly Permission[] = []): Promise<void> {
    const p = store.loadFamilies();
    httpTesting.expectOne(`${API_URL}/profile/families`).flush({
      items: [
        {
          family: { id: FAMILY_ID, name: 'Astafiev Household', home_currency: 'MDL' },
          membership: { member_id: 'm-1', role, permissions, display_name: 'Current' },
        },
      ],
    });
    await p;
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
    }
  }

  async function openPage(
    loan: LoanDetailResponse | null = LOAN,
    payments: readonly LoanPaymentResponse[] = PAYMENTS,
    accounts: readonly AccountLookupItem[] = ACCOUNTS,
    otherLoans: readonly LoanResponse[] = [],
    kinds: readonly LoanKindResponse[] = [MORTGAGE_KIND],
    linkedInsurance: readonly RecurringLookupItem[] = [],
  ): Promise<{ harness: RouterTestingHarness; el: HTMLElement }> {
    const harness = await RouterTestingHarness.create(`/workspace/loans/${LOAN_ID}`);
    TestBed.tick();
    await settle();
    const loanReq = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}`);
    if (loan) {
      loanReq.flush(loan);
    } else {
      loanReq.flush(
        { type: 'urn:home-harmony:error:loan_deleted', title: 'Gone', status: 410, code: 'LOAN_DELETED', detail: 'raw' },
        { status: 410, statusText: 'Gone' },
      );
    }
    httpTesting
      .expectOne(`${API_URL}/loans/${LOAN_ID}/payments?limit=25`)
      .flush({ items: payments, next_cursor: 'cur-2', has_more: true });
    httpTesting.expectOne(`${API_URL}/loan-kinds?include_deleted=true`).flush({ items: kinds });
    httpTesting.expectOne(`${API_URL}/accounts?include_deleted=true`).flush({ items: accounts });
    // Managers also load the loans list, for the cards other loans use (U1).
    for (const req of httpTesting.match(`${API_URL}/loans`)) {
      req.flush({ items: otherLoans });
    }
    for (const req of httpTesting.match(`${API_URL}/recurring?linked_loan_id=${LOAN_ID}`)) {
      req.flush({ items: linkedInsurance });
    }
    await settle();
    await harness.fixture.whenStable();
    return { harness, el: harness.routeNativeElement! };
  }

  it('shows the loan, its suggested payment and the ledger state of every payment', async () => {
    await seed('owner');
    const { el } = await openPage();

    expect(el.textContent).toContain('Apartment mortgage');
    expect(el.textContent).toContain(i18n.t('debt.kind.mortgage'));
    expect(el.querySelector('[data-testid="suggested-payment"]')?.textContent).toContain('2029.54');

    const badges = [...el.querySelectorAll<HTMLElement>('[data-ledger]')].map(
      (badge) => badge.dataset['ledger'],
    );
    expect(badges).toEqual(['reversed', 'pending', 'failed']);
    expect(el.querySelector('[data-payment-id="p-4"]')?.classList.contains('is-reversed')).toBe(true);
    expect(el.querySelector('[data-payment-id="p-4"]')?.textContent).toContain('Reversed 2026-12-07');
    expect(el.querySelector('[data-payment-id="p-3"]')?.textContent).toContain('MAIB Debit ·4821');
  });

  it('offers Reverse only on the latest non-reversed payment', async () => {
    await seed('owner');
    const { el } = await openPage();
    const reverseButtons = el.querySelectorAll('[data-testid="reverse-payment-btn"]');
    expect(reverseButtons).toHaveLength(1);
    expect(reverseButtons[0].closest('[data-payment-id]')?.getAttribute('data-payment-id')).toBe('p-3');
    expect(el.querySelector('[data-testid="record-payment-btn"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="detail-edit-loan-btn"]')).not.toBeNull();
  });

  it('gives a Guest with view_loans only no payment or loan actions', async () => {
    await seed('guest', ['view_loans']);
    const { el } = await openPage();
    expect(el.textContent).toContain('Apartment mortgage');
    expect(el.querySelector('[data-testid="record-payment-btn"]')).toBeNull();
    expect(el.querySelector('[data-testid="reverse-payment-btn"]')).toBeNull();
    expect(el.querySelector('[data-testid="detail-edit-loan-btn"]')).toBeNull();
  });

  it('lets a Guest with record_own_transactions pay from their own account (UI-2)', async () => {
    await seed('guest', ['view_loans', 'record_own_transactions']);
    const { harness, el } = await openPage();
    expect(el.querySelector('[data-testid="detail-edit-loan-btn"]')).toBeNull();
    // p-3 was paid from the guest's own account, so they may reverse it.
    expect(el.querySelector('[data-testid="reverse-payment-btn"]')).not.toBeNull();

    el.querySelector<HTMLButtonElement>('[data-testid="record-payment-btn"]')!.click();
    await harness.fixture.whenStable();
    const options = [...el.querySelectorAll<HTMLOptionElement>('#payment-account-select option')].map(
      (option) => option.value,
    );
    expect(options).toEqual([ACC_MINE]);
  });

  it('still offers Reverse when the payment account was deleted since, but not as a payer', async () => {
    await seed('guest', ['view_loans', 'record_own_transactions']);
    const deleted = ACCOUNTS.map((account) =>
      account.id === ACC_MINE ? { ...account, deleted_at: '2026-12-08T00:00:00Z' } : account,
    );
    const { el } = await openPage(LOAN, PAYMENTS, deleted);
    const reverse = el.querySelector('[data-testid="reverse-payment-btn"]');
    expect(reverse?.closest('[data-payment-id]')?.getAttribute('data-payment-id')).toBe('p-3');
    expect(reverse?.getAttribute('aria-label')).toBe(
      i18n.t('loanDetail.reverseLabel', { date: '2026-12-05' }),
    );
    // Their only account is gone, so there is nothing to pay from.
    expect(el.querySelector('[data-testid="record-payment-btn"]')).toBeNull();
  });

  it('bounds the date window by the newest loaded payment while the latest live one is not loaded', async () => {
    await seed('owner');
    const allReversed = PAYMENTS.map((item) => ({
      ...item,
      reversed_at: item.reversed_at ?? '2026-12-09T00:00:00Z',
    }));
    const { harness, el } = await openPage(LOAN, allReversed);
    expect(el.querySelector('[data-testid="reverse-payment-btn"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="record-payment-btn"]')!.click();
    await harness.fixture.whenStable();
    expect(el.querySelector<HTMLInputElement>('#payment-date-input')!.min).toBe('2026-12-06');
  });

  it('hides Record payment on a paused loan', async () => {
    await seed('owner');
    const { el } = await openPage({ ...LOAN, status: 'paused' });
    expect(el.querySelector('[data-testid="record-payment-btn"]')).toBeNull();
  });

  it('shows INVALID_RESPONSE when the loan body does not match its schema (Zod pilot)', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await seed('owner');
    // A server bug: money as a JSON number. The schema rejects it instead of rendering garbage.
    const broken = {
      ...LOAN,
      current_balance: { amount: 412300, currency: 'MDL' },
    } as unknown as LoanDetailResponse;
    const { el } = await openPage(broken);

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.INVALID_RESPONSE'),
    );
    expect(consoleError).toHaveBeenCalledWith(
      '[INVALID_RESPONSE] LoanDetailResponse',
      expect.any(Array),
    );
    consoleError.mockRestore();
  });

  it('renders status and ledger values it does not know with a neutral fallback, and offers no edit', async () => {
    await seed('owner');
    const future = { ...LOAN, status: 'in_collection' } as unknown as LoanDetailResponse;
    const payments = [
      { ...PAYMENTS[1], ledger_status: 'archived' },
    ] as unknown as readonly LoanPaymentResponse[];
    const { el } = await openPage(future, payments);

    expect(el.querySelector('.loan-status')?.textContent?.trim()).toBe(
      i18n.t('common.unknownValue'),
    );
    expect(el.querySelector('[data-testid="detail-edit-loan-btn"]')).toBeNull();
    expect(el.querySelector<HTMLElement>('[data-ledger]')?.dataset['ledger']).toBe('unknown');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('replaces the page with a card for a deleted loan (410)', async () => {
    await seed('owner');
    const { el } = await openPage(null);
    expect(el.querySelector('[data-testid="loan-unavailable-card"]')?.textContent).toContain(
      i18n.t('loanDetail.deletedTitle'),
    );
    expect(el.querySelector('table')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('appends the next page of payments', async () => {
    await seed('owner');
    const { harness, el } = await openPage();
    const loadMore = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === i18n.t('pagination.loadMore'),
    )!;
    loadMore.click();
    httpTesting
      .expectOne(`${API_URL}/loans/${LOAN_ID}/payments?limit=25&cursor=cur-2`)
      .flush({ items: [payment('p-1', '2026-10-05', ACC_MINE)], next_cursor: null, has_more: false });
    await settle();
    await harness.fixture.whenStable();
    expect(el.querySelectorAll('[data-payment-id]')).toHaveLength(4);
  });

  describe('card linking (U1)', () => {
    it('offers Link card on an unlinked credit-card loan and lists only free cards', async () => {
      await seed('owner');
      const { harness, el } = await openPage(CARD_LOAN, [], CARD_ACCOUNTS, [OTHER_LOAN], [CARD_KIND]);
      expect(el.querySelector('[data-testid="unlink-card-btn"]')).toBeNull();

      el.querySelector<HTMLButtonElement>('[data-testid="link-card-btn"]')!.click();
      await harness.fixture.whenStable();
      const options = [...document.querySelectorAll<HTMLOptionElement>('#link-card-select option')].map(
        (option) => option.value,
      );
      expect(options).toEqual([CARD_FREE]);

      document.querySelector<HTMLButtonElement>('[data-testid="confirm-link"]')!.click();
      const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN_ID}/link`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ account_id: CARD_FREE });
      // `POST /link` answers a `LoanResponse`, without the suggested payment.
      const plain: Record<string, unknown> = { ...CARD_LOAN };
      delete plain['suggested_next_payment'];
      req.flush({ ...plain, linked_account_id: CARD_FREE, balance_source: 'linked_account' });
      await settle();
      TestBed.tick();
      await settle();
      // The page reloads payments and the loans list behind the linked view.
      httpTesting.match(`${API_URL}/loans/${LOAN_ID}`).forEach((r) =>
        r.flush({ ...CARD_LOAN, linked_account_id: CARD_FREE, balance_source: 'linked_account' }),
      );
      httpTesting
        .match(`${API_URL}/loans/${LOAN_ID}/payments?limit=25`)
        .forEach((r) => r.flush({ items: [], next_cursor: null, has_more: false }));
      httpTesting.match(`${API_URL}/loans`).forEach((r) => r.flush({ items: [OTHER_LOAN] }));
      await settle();
      await harness.fixture.whenStable();

      expect(el.querySelector('[data-testid="linked-tag"]')?.textContent).toContain('Visa Gold ·4410');
      expect(el.querySelector('[data-testid="unlink-card-btn"]')).not.toBeNull();
      expect(el.textContent).toContain(i18n.t('loanDetail.cardDebt'));
    });

    it('offers no Link card on a loan of another kind', async () => {
      await seed('owner');
      const { el } = await openPage(LOAN, PAYMENTS, CARD_ACCOUNTS);
      expect(el.querySelector('[data-testid="link-card-btn"]')).toBeNull();
    });

    it('shows a linked loan with the card debt and payments paid into the card', async () => {
      await seed('owner');
      const linked: LoanDetailResponse = {
        ...CARD_LOAN,
        linked_account_id: CARD_FREE,
        balance_source: 'linked_account',
      };
      const paid = [payment('p-9', '2026-12-05', ACC_MINE, { destination_account_id: CARD_FREE })];
      const { el } = await openPage(linked, paid, CARD_ACCOUNTS, [], [CARD_KIND]);

      expect(el.querySelector('[data-testid="balance-note"]')?.textContent).toContain(
        i18n.t('loanDetail.cardDebtNote'),
      );
      expect(el.querySelector('[data-payment-id="p-9"]')?.textContent).toContain(
        'MAIB Debit ·4821 → Visa Gold ·4410',
      );
      expect(el.querySelector('[data-payment-id="p-9"] [data-testid="reverse-payment-btn"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="link-card-btn"]')).toBeNull();
    });

    it('marks a payment made while linked as not reversible after unlink', async () => {
      await seed('owner');
      const paid = [payment('p-9', '2026-12-05', ACC_MINE, { destination_account_id: CARD_FREE })];
      const { el } = await openPage(CARD_LOAN, paid, CARD_ACCOUNTS, [], [CARD_KIND]);

      expect(el.querySelector('[data-testid="was-linked-notice"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="reverse-payment-btn"]')).toBeNull();
      expect(el.querySelector('[data-testid="not-reversible-after-unlink"]')).not.toBeNull();
    });

    it('locks a payment into a former card after the loan was linked to another (LN-27)', async () => {
      await seed('owner');
      const relinked: LoanDetailResponse = {
        ...CARD_LOAN,
        linked_account_id: CARD_TAKEN,
        balance_source: 'linked_account',
      };
      const paid = [payment('p-9', '2026-12-05', ACC_MINE, { destination_account_id: CARD_FREE })];
      const { el } = await openPage(relinked, paid, CARD_ACCOUNTS, [], [CARD_KIND]);

      // The server compares with the current card, so Reverse would only earn a 409.
      expect(el.querySelector('[data-testid="reverse-payment-btn"]')).toBeNull();
      expect(el.querySelector('[data-testid="not-reversible-after-unlink"]')).not.toBeNull();
      // Still linked: the notice about an unlinked loan does not apply.
      expect(el.querySelector('[data-testid="was-linked-notice"]')).toBeNull();
    });

    it('shows what left a payer account in another currency under the payer (LN-56)', async () => {
      await seed('owner');
      const paid = [
        payment('p-9', '2026-12-05', ACC_MINE, { source_amount: { amount: '258.60', currency: 'EUR' } }),
      ];
      const { el } = await openPage(LOAN, paid);
      expect(
        el.querySelector('[data-payment-id="p-9"] [data-testid="payment-source-amount"]')?.textContent,
      ).toContain('258.60 EUR');
    });
  });

  describe('linked insurance and payoff review (M16, S6-P0-15)', () => {
    const POLICY: RecurringLookupItem = {
      id: 'rp-ins-1',
      name: 'Mortgage Property Insurance',
      amount: { amount: '1200.00', currency: 'MDL' },
      monthly_share: { amount: '100.00', currency: 'MDL' },
      frequency: 'annual',
      next_due_date: '2027-03-31',
      is_active: true,
      linked_loan_id: LOAN_ID,
    };

    it('renders linked insurance policies on an active loan without showing the paid-off banner', async () => {
      await seed('owner');
      const activeWithInsurance: LoanDetailResponse = {
        ...LOAN,
        linked_insurance_count: 1,
      };
      const { el } = await openPage(activeWithInsurance, PAYMENTS, ACCOUNTS, [], [MORTGAGE_KIND], [
        POLICY,
      ]);

      expect(el.querySelector('[data-testid="paid-off-insurance-prompt"]')).toBeNull();
      const section = el.querySelector('[data-testid="linked-insurance-section"]');
      expect(section).not.toBeNull();
      expect(section?.textContent).toContain('Mortgage Property Insurance');
      expect(section?.textContent).toContain('100.00 MDL');
    });

    it('shows the review linked insurance banner when status is paid_off and linked_insurance_count > 0', async () => {
      await seed('member');
      const paidOffWithInsurance: LoanDetailResponse = {
        ...LOAN,
        status: 'paid_off',
        linked_insurance_count: 1,
      };
      const { el } = await openPage(paidOffWithInsurance, PAYMENTS, ACCOUNTS, [], [MORTGAGE_KIND], [
        POLICY,
      ]);

      const banner = el.querySelector('[data-testid="paid-off-insurance-prompt"]');
      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain(i18n.t('loanDetail.insurance.paidOffBannerTitle'));
      expect(banner?.querySelector('a[href="/workspace/recurring"]')).not.toBeNull();
    });

    it('skips GET /recurring for Guest without view_recurring while keeping the paid-off banner from linked_insurance_count', async () => {
      await seed('guest', ['view_loans']);
      const paidOffWithInsurance: LoanDetailResponse = {
        ...LOAN,
        status: 'paid_off',
        linked_insurance_count: 2,
      };
      const { el } = await openPage(paidOffWithInsurance);

      httpTesting.expectNone(`${API_URL}/recurring?linked_loan_id=${LOAN_ID}`);
      expect(el.querySelector('[data-testid="linked-insurance-section"]')).toBeNull();
      const banner = el.querySelector('[data-testid="paid-off-insurance-prompt"]');
      expect(banner).not.toBeNull();
      expect(banner?.querySelector('a[href="/workspace/recurring"]')).toBeNull();
    });
  });
});
