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
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import type {
  LoanDetailResponse,
  PaymentPurpose,
  RecordLoanPaymentRequest,
} from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import {
  addDecimals,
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
  paidAt: string;
  sourceAccountId: string;
}

type Step = 'form' | 'confirm';

/** Record payment dialog, mock M5: form, then a confirm step, then `POST /loans/{id}/payments`. */
@Component({
  selector: 'app-record-payment-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, FormField, HlmButton, HlmInput, MoneyDisplay, TranslatePipe],
  templateUrl: './record-payment-dialog.html',
  styleUrl: './record-payment-dialog.css',
})
export class RecordPaymentDialog {
  readonly loan = input.required<LoanDetailResponse>();
  /** Accounts the caller may pay from, already filtered to the loan currency (UI-2). */
  readonly payers = input.required<readonly AccountLookupItem[]>();
  /** `paid_at` of the newest non-reversed payment, for the `LN-50` lower bound. */
  readonly latestPaidAt = input<string | null>(null);
  readonly closed = output<void>();
  readonly recorded = output<void>();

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

  private readonly model = signal<PaymentFormModel>({
    purpose: 'installment',
    amount: '',
    principal: '',
    interest: '',
    paidAt: '',
    sourceAccountId: '',
  });

  protected readonly window = computed(() =>
    paymentDateWindow(this.loan().opened_at, this.latestPaidAt(), new Date()),
  );

  protected readonly isExtra = computed(() => this.model().purpose === 'extra');
  /** Principal and interest as they will be sent: an extra payment is all principal (UI-4). */
  protected readonly effectivePrincipal = computed(() =>
    this.isExtra() ? this.model().amount.trim() : this.model().principal.trim(),
  );
  protected readonly effectiveInterest = computed(() =>
    this.isExtra() ? '0.00' : this.model().interest.trim(),
  );

  protected readonly paymentForm: FieldTree<PaymentFormModel> = form(this.model, (p) => {
    disabled(p, () => this.submitting());
    validate(p.amount, ({ value }) =>
      isValidPositiveAmount(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.principal, ({ value, valueOf }) => {
      if (valueOf(p.purpose) === 'extra') {
        return undefined;
      }
      if (!isValidNonNegativeAmount(value())) {
        return { kind: 'portion' };
      }
      return isDecimalGreater(value(), this.loan().current_balance.amount)
        ? { kind: 'overpayment' }
        : undefined;
    });
    validate(p.interest, ({ value, valueOf }) =>
      valueOf(p.purpose) === 'installment' && !isValidNonNegativeAmount(value())
        ? { kind: 'portion' }
        : undefined,
    );
    validate(p.paidAt, ({ value }) => {
      const { min, max } = this.window();
      const date = value();
      return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= min && date <= max
        ? undefined
        : { kind: 'date' };
    });
    validate(p.sourceAccountId, ({ value }) => (value() ? undefined : { kind: 'required' }));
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

  /** Extra payment larger than the balance (`422 LOAN_OVERPAYMENT`), caught before sending. */
  protected readonly extraOverpays = computed(
    () =>
      this.isExtra() &&
      isValidPositiveAmount(this.model().amount) &&
      isDecimalGreater(this.model().amount, this.loan().current_balance.amount),
  );

  protected readonly payerLabel = computed(() => {
    const payer = this.payers().find((item) => item.id === this.model().sourceAccountId);
    if (!payer) {
      return '';
    }
    return payer.last_four ? `${payer.name} ·${payer.last_four}` : payer.name;
  });

  protected readonly balanceAfter = computed(() =>
    addDecimals(this.loan().current_balance.amount, this.effectivePrincipal(), -1),
  );

  /** An installment moves the schedule one anchored month; an extra payment never does (`LN-18`). */
  protected readonly nextDateAfter = computed(() => {
    const loan = this.loan();
    return this.isExtra()
      ? loan.next_payment_date
      : shiftAnchoredMonth(loan.next_payment_date, loan.payment_due_day, 1);
  });

  protected readonly principalErrorKey = computed((): TranslationKey => {
    const kinds = this.paymentForm.principal().errors().map((error) => error.kind);
    return kinds.includes('overpayment') ? 'paymentDialog.overpayment' : 'paymentDialog.portionInvalid';
  });

  constructor() {
    effect(() => {
      const loan = this.loan();
      const payers = this.payers();
      untracked(() => this.prefill(loan, payers, 'installment'));
    });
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
    this.paymentForm().markAsTouched();
    for (const field of [
      this.paymentForm.amount,
      this.paymentForm.principal,
      this.paymentForm.interest,
      this.paymentForm.paidAt,
      this.paymentForm.sourceAccountId,
    ]) {
      field().markAsTouched();
    }
    if (this.paymentForm().invalid() || this.splitState() !== 'ok' || this.extraOverpays()) {
      return;
    }
    this.step.set('confirm');
  }

  protected backToForm(): void {
    this.errorMessage.set(null);
    this.step.set('form');
  }

  protected async confirm(): Promise<void> {
    if (this.submitting()) {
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
    } finally {
      this.submitting.set(false);
    }
  }

  private buildPayload(): RecordLoanPaymentRequest {
    const m = this.model();
    const currency = this.loan().principal.currency;
    return {
      amount: { amount: m.amount.trim(), currency },
      principal_portion: { amount: this.effectivePrincipal(), currency },
      interest_portion: { amount: this.effectiveInterest(), currency },
      paid_at: m.paidAt,
      source_account_id: m.sourceAccountId,
      purpose: m.purpose,
      idempotency_key: this.idempotencyKey,
    };
  }

  /** Installment: the server's suggested split. Extra: amount only, all principal (UI-4). */
  private prefill(
    loan: LoanDetailResponse,
    payers: readonly AccountLookupItem[],
    purpose: PaymentPurpose,
  ): void {
    const current = this.model();
    const suggestion = loan.suggested_next_payment;
    const { min, max } = paymentDateWindow(loan.opened_at, this.latestPaidAt(), new Date());
    const today = isoDateUtc(new Date());
    const paidAt = current.paidAt || (today < min ? min : today > max ? max : today);
    const sourceAccountId = payers.some((item) => item.id === current.sourceAccountId)
      ? current.sourceAccountId
      : (payers[0]?.id ?? '');
    const installment = purpose === 'installment';
    this.paymentForm().reset({
      purpose,
      amount: installment ? (suggestion?.amount.amount ?? loan.monthly_payment.amount) : '',
      principal: installment ? (suggestion?.principal_portion.amount ?? '') : '',
      interest: installment ? (suggestion?.interest_portion.amount ?? '') : '0.00',
      paidAt,
      sourceAccountId,
    });
  }
}
