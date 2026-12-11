import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { disabled, type FieldTree, form, FormField, validate } from '@angular/forms/signals';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmInput } from '@spartan-ng/helm/input';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { FieldError } from '../../../../shared/directives/field-error';
import { RadioGroup } from '../../../../shared/directives/radio-group';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import {
  type ExchangeRateResponse,
  type LoanDetailResponse,
  parseExchangeRateResponse,
  type PaymentPurpose,
  type RecordLoanPaymentRequest,
} from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import {
  addDecimals,
  convertAtRate,
  formatRate,
  impliedRate,
  isDecimalGreater,
  isoDateUtc,
  isPaymentSplitBalanced,
  isValidNonNegativeAmount,
  isValidPositiveAmount,
  paymentDateWindow,
  shiftAnchoredMonth,
} from '../../utils/loan-policy';

interface PaymentFormModel {
  purpose: PaymentPurpose;
  /** Decimal strings only (rules §4). For an extra payment principal follows the amount. */
  amount: string;
  principal: string;
  interest: string;
  paidDate: string;
  sourceAccountId: string;
  /** What left a payer account in another currency, in its currency (`LN-55`); else unused. */
  sourceAmount: string;
}

type Step = 'form' | 'confirm';

/** A translated line with its parameters. */
interface Line {
  readonly key: TranslationKey;
  readonly params: Readonly<Record<string, string>>;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Refusals that mean the loan or the payer account changed: retrying cannot succeed. */
const STALE_CODES: ReadonlySet<string> = new Set([
  'LOAN_NOT_ACTIVE',
  'LOAN_DELETED',
  'ACCOUNT_DELETED',
]);

/** Record payment dialog, mock M5: form, then a confirm step, then `POST /loans/{id}/payments`. */
@Component({
  selector: 'app-record-payment-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DialogShell,
    FieldError,
    FormField,
    HlmButton,
    HlmInput,
    MoneyDisplay,
    RadioGroup,
    TranslatePipe,
  ],
  templateUrl: './record-payment-dialog.html',
  styleUrl: './record-payment-dialog.css',
})
export class RecordPaymentDialog {
  readonly loan = input.required<LoanDetailResponse>();
  /** Accounts the caller may pay from (UI-2), those in the loan currency first (mock M13). */
  readonly payers = input.required<readonly AccountLookupItem[]>();
  /** `paid_date` of the newest non-reversed payment, for the `LN-50` lower bound. */
  readonly latestPaidDate = input<string | null>(null);
  /** Name of the linked card the payment goes into (mock M11); unused for a manual loan. */
  readonly cardLabel = input('');
  readonly closed = output<void>();
  readonly recorded = output<void>();
  /** The loan or the payer changed under the dialog; the page reloads once it closes. */
  readonly stale = output<void>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly purposes: readonly PaymentPurpose[] = ['installment', 'extra'];

  /**
   * One key per dialog open, reused by every retry, so a request that reached the server before the
   * connection dropped is never recorded twice (`200` replay).
   */
  private readonly idempotencyKey = crypto.randomUUID();

  protected readonly step = signal<Step>('form');
  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  /** Set after a refusal no retry can fix (see `STALE_CODES`). */
  protected readonly blocked = signal(false);

  private readonly model = signal<PaymentFormModel>({
    purpose: 'installment',
    amount: '',
    principal: '',
    interest: '',
    paidDate: '',
    sourceAccountId: '',
    sourceAmount: '',
  });

  /**
   * "Now" for the `LN-50` window, refreshed on Continue: a dialog left open past midnight UTC then
   * accepts the new tomorrow. The window only widens with time, so Record needs no second check.
   */
  private readonly now = signal(new Date());

  protected readonly window = computed(() =>
    paymentDateWindow(this.loan().opened_date, this.latestPaidDate(), this.now()),
  );

  protected readonly isExtra = computed(() => this.model().purpose === 'extra');
  /**
   * A linked card loan (`LN-26`): the whole amount repays the card (interest `0.00`), and an amount
   * above the card debt is allowed; the rest stays on the card as a credit balance.
   */
  protected readonly isLinked = computed(() => this.loan().linked_account_id !== null);
  protected readonly effectivePrincipal = computed(() => this.model().principal.trim());
  protected readonly effectiveInterest = computed(() => this.model().interest.trim());

  protected readonly paymentForm: FieldTree<PaymentFormModel> = form(this.model, (p) => {
    disabled(p, () => this.submitting() || this.blocked());
    validate(p.amount, ({ value }) =>
      isValidPositiveAmount(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.principal, ({ value }) => {
      if (!isValidNonNegativeAmount(value())) {
        return { kind: 'portion' };
      }
      // `422 LOAN_OVERPAYMENT`, caught before sending; a linked loan has no such check (`LN-26`).
      return !this.isLinked() && isDecimalGreater(value(), this.loan().current_balance.amount)
        ? { kind: 'overpayment' }
        : undefined;
    });
    validate(p.interest, ({ value }) =>
      isValidNonNegativeAmount(value()) ? undefined : { kind: 'portion' },
    );
    validate(p.paidDate, ({ value }) => {
      const { min, max } = this.window();
      const date = value();
      return ISO_DATE.test(date) && date >= min && date <= max
        ? undefined
        : { kind: 'date' };
    });
    validate(p.sourceAccountId, ({ value }) => (value() ? undefined : { kind: 'required' }));
    // `422 CROSS_CURRENCY_SOURCE_AMOUNT_REQUIRED`, caught before sending (`LN-55`).
    validate(p.sourceAmount, ({ value }) =>
      !this.isCrossCurrency() || isValidPositiveAmount(value()) ? undefined : { kind: 'amount' },
    );
  });

  protected readonly payer = computed(() =>
    this.payers().find((item) => item.id === this.model().sourceAccountId),
  );
  protected readonly loanCurrency = computed(() => this.loan().principal.currency);
  protected readonly payersInLoanCurrency = computed(() =>
    this.payers().filter((item) => item.currency === this.loanCurrency()),
  );
  protected readonly payersOtherCurrency = computed(() =>
    this.payers().filter((item) => item.currency !== this.loanCurrency()),
  );
  /** The payer account is in another currency than the loan: a `source_amount` is sent. */
  protected readonly isCrossCurrency = computed(() => {
    const payer = this.payer();
    return payer !== undefined && payer.currency !== this.loanCurrency();
  });

  /**
   * Official rate for the payment date (`GET /exchange-rates`): `1 loan currency = rate payer
   * currency`. Only a suggestion; the server takes whatever amount is sent.
   */
  private readonly rateQuery = computed(() => {
    const payer = this.payer();
    const date = this.model().paidDate;
    // A string, so typing in other fields (a new model object) does not fetch the rate again.
    return this.isCrossCurrency() && payer && ISO_DATE.test(date)
      ? `${payer.currency}|${this.loanCurrency()}|${date}`
      : null;
  });

  private readonly rateResource = httpResource<ExchangeRateResponse>(
    () => {
      const query = this.rateQuery();
      if (!query) {
        return undefined;
      }
      const [base, quote, date] = query.split('|');
      return this.api.exchangeRateRequest(base, quote, date);
    },
    { parse: parseExchangeRateResponse },
  );

  protected readonly rate = computed(() =>
    this.isCrossCurrency() && this.rateResource.hasValue() ? this.rateResource.value() : null,
  );
  protected readonly rateLoading = computed(
    () => this.isCrossCurrency() && this.rateResource.isLoading(),
  );

  /** `amount × rate` in the payer currency, or `null` without a rate or a valid amount. */
  protected readonly suggestedSource = computed(() => {
    const rate = this.rate();
    const amount = this.model().amount.trim();
    return rate && isValidPositiveAmount(amount) ? convertAtRate(amount, rate.rate) : null;
  });

  /** The user typed their own converted amount (it no longer follows the rate). */
  private readonly sourceEdited = computed(
    () =>
      this.paymentForm.sourceAmount().dirty() &&
      this.model().sourceAmount.trim() !== this.suggestedSource(),
  );

  private rateParams(rate: ExchangeRateResponse): Record<string, string> {
    return {
      quote: rate.quote_currency,
      base: rate.base_currency,
      rate: formatRate(rate.rate),
      provider: rate.provider.toUpperCase(),
      date: rate.rate_date,
    };
  }

  /** Hint under the converted amount (mock M13). */
  protected readonly rateHint = computed((): Line | null => {
    if (!this.isCrossCurrency()) {
      return null;
    }
    if (this.rateLoading()) {
      return { key: 'paymentDialog.rateLoading', params: {} };
    }
    const rate = this.rate();
    if (!rate) {
      return {
        key: 'paymentDialog.rateMissing',
        params: {
          quote: this.loanCurrency(),
          base: this.payer()?.currency ?? '',
          date: this.model().paidDate,
          amount: this.model().amount.trim(),
        },
      };
    }
    return this.sourceEdited()
      ? {
          key: 'paymentDialog.rateEdited',
          params: { ...this.rateParams(rate), suggested: this.suggestedSource() ?? '' },
        }
      : { key: 'paymentDialog.rateOfficial', params: this.rateParams(rate) };
  });

  /** Rate row of the confirm step: official, the user's bank, or implied by the two amounts. */
  protected readonly rateLine = computed((): Line | null => {
    if (!this.isCrossCurrency()) {
      return null;
    }
    const rate = this.rate();
    const source = this.model().sourceAmount.trim();
    const implied = impliedRate(source, this.model().amount.trim()) ?? '';
    const params = { quote: this.loanCurrency(), base: this.payer()?.currency ?? '' };
    if (rate && source === this.suggestedSource()) {
      return { key: 'paymentDialog.rateLineOfficial', params: this.rateParams(rate) };
    }
    return rate
      ? {
          key: 'paymentDialog.rateLineEdited',
          params: { ...params, rate: implied, official: formatRate(rate.rate) },
        }
      : { key: 'paymentDialog.rateLineImplied', params: { ...params, rate: implied } };
  });

  /** Split check on decimal strings; only meaningful once every part parses. */
  protected readonly splitState = computed((): 'ok' | 'mismatch' | 'pending' => {
    const amount = this.model().amount.trim();
    const principal = this.effectivePrincipal();
    const interest = this.effectiveInterest();
    if (
      !isValidPositiveAmount(amount) ||
      !isValidNonNegativeAmount(principal) ||
      !isValidNonNegativeAmount(interest)
    ) {
      return 'pending';
    }
    return isPaymentSplitBalanced(amount, principal, interest) ? 'ok' : 'mismatch';
  });

  protected readonly payerLabel = computed(() => {
    const payer = this.payer();
    if (!payer) {
      return '';
    }
    return payer.last_four ? `${payer.name} ·${payer.last_four}` : payer.name;
  });

  protected readonly balanceAfter = computed(() => {
    const after = addDecimals(this.loan().current_balance.amount, this.effectivePrincipal(), -1);
    // The derived card debt floors at zero (`LN-25`).
    return this.isLinked() && after.startsWith('-') ? '0.00' : after;
  });

  /** Linked loan: the part of the amount above the card debt, or `null` when it fits. */
  protected readonly amountAboveDebt = computed(() => {
    const amount = this.model().amount.trim();
    const debt = this.loan().current_balance.amount;
    return this.isLinked() && isValidPositiveAmount(amount) && isDecimalGreater(amount, debt)
      ? addDecimals(amount, debt, -1)
      : null;
  });

  /** An installment moves the schedule one anchored month; an extra payment never does (`LN-18`). */
  protected readonly nextDateAfter = computed(() => {
    const loan = this.loan();
    return this.isExtra()
      ? loan.next_payment_date
      : shiftAnchoredMonth(loan.next_payment_date, loan.payment_due_day, 1);
  });

  protected readonly principalErrorKey = computed((): TranslationKey => {
    const kinds = this.paymentForm
      .principal()
      .errors()
      .map((error) => error.kind);
    return kinds.includes('overpayment')
      ? 'paymentDialog.overpayment'
      : 'paymentDialog.portionInvalid';
  });

  constructor() {
    effect(() => {
      const loan = this.loan();
      const payers = this.payers();
      untracked(() => this.prefill(loan, payers, 'installment'));
    });
    effect(() => {
      const { purpose, amount } = this.model();
      untracked(() => this.principalFollowsAmount(purpose, amount));
    });
    effect(() => {
      const payerId = this.model().sourceAccountId;
      const suggestion = this.suggestedSource();
      const loading = this.rateLoading();
      untracked(() => this.sourceFollowsRate(payerId, suggestion, loading));
    });
  }

  /**
   * UI-4: an extra payment starts as all principal; principal follows the amount until the user
   * edits the split themselves. A linked loan is always all principal (`LN-26`).
   */
  private principalFollowsAmount(purpose: PaymentPurpose, amount: string): void {
    const principal = this.paymentForm.principal();
    const follows =
      this.isLinked() ||
      (purpose === 'extra' && !principal.dirty() && !this.paymentForm.interest().dirty());
    if (follows && principal.value() !== amount) {
      principal.value.set(amount);
    }
  }

  /** Payer account last seen by `sourceFollowsRate`. */
  private lastPayerId = '';

  /**
   * Mock M13: the converted amount follows the rate (date, amount) until the user types their own;
   * choosing another payer account starts over.
   */
  private sourceFollowsRate(payerId: string, suggestion: string | null, loading: boolean): void {
    const field = this.paymentForm.sourceAmount();
    if (payerId !== this.lastPayerId) {
      this.lastPayerId = payerId;
      field.reset('');
    }
    if (!loading && !field.dirty() && field.value() !== (suggestion ?? '')) {
      field.value.set(suggestion ?? '');
    }
  }

  protected purposeLabelKey(purpose: PaymentPurpose): TranslationKey {
    return `loanDetail.purpose.${purpose}` as const;
  }

  protected choosePurpose(purpose: PaymentPurpose): void {
    if (this.model().purpose !== purpose) {
      this.prefill(this.loan(), this.payers(), purpose);
    }
  }

  protected toConfirm(event: Event): void {
    event.preventDefault();
    this.errorMessage.set(null);
    this.now.set(new Date());
    this.paymentForm().markAsTouched();
    for (const field of [
      this.paymentForm.amount,
      this.paymentForm.principal,
      this.paymentForm.interest,
      this.paymentForm.paidDate,
      this.paymentForm.sourceAccountId,
      this.paymentForm.sourceAmount,
    ]) {
      field().markAsTouched();
    }
    if (this.paymentForm().invalid() || this.splitState() !== 'ok') {
      return;
    }
    this.step.set('confirm');
  }

  protected backToForm(): void {
    this.errorMessage.set(null);
    this.step.set('form');
  }

  protected async confirm(): Promise<void> {
    if (this.submitting() || this.blocked()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.recordPayment(this.loan().id, this.buildPayload());
      this.recorded.emit();
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
      if (err instanceof ApiHttpError && STALE_CODES.has(err.code)) {
        this.blocked.set(true);
        this.stale.emit();
      }
    } finally {
      this.submitting.set(false);
    }
  }

  private buildPayload(): RecordLoanPaymentRequest {
    const m = this.model();
    const currency = this.loan().principal.currency;
    const payer = this.payer();
    return {
      amount: { amount: m.amount.trim(), currency },
      principal_portion: { amount: this.effectivePrincipal(), currency },
      interest_portion: { amount: this.effectiveInterest(), currency },
      paid_date: m.paidDate,
      source_account_id: m.sourceAccountId,
      ...(this.isCrossCurrency() && payer
        ? { source_amount: { amount: m.sourceAmount.trim(), currency: payer.currency } }
        : {}),
      purpose: m.purpose,
      idempotency_key: this.idempotencyKey,
    };
  }

  /** Installment: the server's suggested split. Extra: interest `0.00`, principal follows amount. */
  private prefill(
    loan: LoanDetailResponse,
    payers: readonly AccountLookupItem[],
    purpose: PaymentPurpose,
  ): void {
    const current = this.model();
    const suggestion = loan.suggested_next_payment;
    const { min, max } = paymentDateWindow(loan.opened_date, this.latestPaidDate(), new Date());
    const today = isoDateUtc(new Date());
    const paidDate = current.paidDate || (today < min ? min : today > max ? max : today);
    const sourceAccountId = payers.some((item) => item.id === current.sourceAccountId)
      ? current.sourceAccountId
      : (payers[0]?.id ?? '');
    const installment = purpose === 'installment';
    const amount = installment ? (suggestion?.amount.amount ?? loan.monthly_payment.amount) : '';
    const linked = loan.linked_account_id !== null;
    this.paymentForm().reset({
      purpose,
      amount,
      principal: linked ? amount : installment ? (suggestion?.principal_portion.amount ?? '') : '',
      interest: linked || !installment ? '0.00' : (suggestion?.interest_portion.amount ?? ''),
      paidDate,
      sourceAccountId,
      sourceAmount: current.sourceAccountId === sourceAccountId ? current.sourceAmount : '',
    });
  }
}
