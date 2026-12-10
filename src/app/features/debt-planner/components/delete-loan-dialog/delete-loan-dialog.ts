import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { LoanResponse } from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';

/** Soft-delete confirmation (`DELETE /loans/{id}`). */
@Component({
  selector: 'app-delete-loan-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, TranslatePipe],
  templateUrl: './delete-loan-dialog.html',
})
export class DeleteLoanDialog {
  readonly loan = input.required<LoanResponse>();
  readonly closed = output<void>();
  readonly deleted = output<string>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async confirmDelete(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    const loanId = this.loan().id;
    try {
      await this.api.deleteLoan(loanId);
      this.deleted.emit(loanId);
    } catch (err: unknown) {
      // An already deleted loan (`410 LOAN_DELETED`) is gone either way: drop it from the list.
      if (err instanceof ApiHttpError && err.code === 'LOAN_DELETED') {
        this.deleted.emit(loanId);
        return;
      }
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    } finally {
      this.submitting.set(false);
    }
  }
}
