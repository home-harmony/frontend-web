import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { LoanDetailResponse, LoanPaymentResponse } from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import {
  addDecimals,
  isDecimalGreater,
  paymentPurposeLabelKey,
  shiftAnchoredMonth,
} from '../../utils/loan-policy';

/** Codes that mean the history moved on under the dialog: the caller reloads it. */
const STALE_CODES: ReadonlySet<string> = new Set(['PAYMENT_NOT_LATEST', 'PAYMENT_ALREADY_REVERSED']);

/** Reverse latest payment, mock M6 (`POST /loans/{id}/payments/{payment_id}/reverse`). */
@Component({
  selector: 'app-reverse-payment-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, TranslatePipe],
  templateUrl: './reverse-payment-dialog.html',
  styleUrl: '../record-payment-dialog/record-payment-dialog.css',
})
export class ReversePaymentDialog {
  readonly loan = input.required<LoanDetailResponse>();
  readonly payment = input.required<LoanPaymentResponse>();
  readonly accountLabel = input('');
  readonly closed = output<void>();
  readonly reversed = output<void>();
  /** A newer payment or an earlier reversal won the race: reload the history. */
  readonly stale = output<void>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly blocked = signal(false);

  /** What the payer account gets back: the converted amount of a cross-currency payment (`LD-31`). */
  protected readonly refunded = computed(
    () => this.payment().source_amount ?? this.payment().amount,
  );

  /**
   * A linked loan's debt is `max(0, −card balance)` (`LN-25`): at `0.00` the card may hold a credit,
   * so the debt after reversing is unknown here (between `0.00` and the payment).
   */
  protected readonly cardDebtUnknown = computed(
    () =>
      this.loan().linked_account_id !== null &&
      !isDecimalGreater(this.loan().current_balance.amount, '0'),
  );

  /** The balance goes back up by the principal the payment took off. */
  protected readonly balanceAfter = computed(() =>
    addDecimals(this.loan().current_balance.amount, this.payment().principal_portion.amount),
  );

  /**
   * An installment moved the schedule one anchored month, so reversing moves it back; an extra
   * payment never moved it (`LN-18`). The server restores the stored previous date.
   */
  protected readonly nextDateAfter = computed(() => {
    const loan = this.loan();
    return this.payment().purpose === 'installment'
      ? shiftAnchoredMonth(loan.next_payment_date, loan.payment_due_day, -1)
      : loan.next_payment_date;
  });

  protected purposeLabelKey(): TranslationKey {
    return paymentPurposeLabelKey(this.payment().purpose);
  }

  protected async confirm(): Promise<void> {
    if (this.submitting() || this.blocked()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.reversePayment(this.loan().id, this.payment().id);
      this.reversed.emit();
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
}
