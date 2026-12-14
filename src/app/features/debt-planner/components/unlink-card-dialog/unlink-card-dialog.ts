import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { LoanResponse } from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';

/** Refusals that mean the loan changed under the dialog: the page reloads it once it closes. */
const STALE_CODES: ReadonlySet<string> = new Set(['LOAN_NOT_LINKED', 'LOAN_DELETED']);

/**
 * `POST /loans/{id}/unlink`, mock M10: the balance freezes at today's card debt and payments made
 * while linked can no longer be reversed (`LN-27`).
 */
@Component({
  selector: 'app-unlink-card-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, TranslatePipe],
  templateUrl: './unlink-card-dialog.html',
})
export class UnlinkCardDialog {
  readonly loan = input.required<LoanResponse>();
  readonly cardLabel = input.required<string>();
  /** Non-reversed payments made while linked, when the whole history is loaded; else `null`. */
  readonly linkedPaymentCount = input<number | null>(null);
  readonly closed = output<void>();
  readonly unlinked = output<LoanResponse>();
  readonly stale = output<void>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly blocked = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async confirm(): Promise<void> {
    if (this.submitting() || this.blocked()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    try {
      this.unlinked.emit(await this.api.unlinkLoan(this.loan().id));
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
