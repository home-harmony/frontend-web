import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { RecurringPaymentResponse } from '../../models/recurring-dto';
import { RecurringApi } from '../../services/recurring-api';

/** Soft-delete confirmation (`DELETE /recurring/{id}`, M15). */
@Component({
  selector: 'app-delete-recurring-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, TranslatePipe],
  templateUrl: './delete-recurring-dialog.html',
})
export class DeleteRecurringDialog {
  readonly item = input.required<RecurringPaymentResponse>();
  readonly closed = output<void>();
  readonly deleted = output<string>();

  private readonly api = inject(RecurringApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async confirmDelete(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    const id = this.item().id;
    try {
      await this.api.delete(id);
      this.deleted.emit(id);
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && err.code === 'RECURRING_PAYMENT_NOT_FOUND') {
        this.deleted.emit(id);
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
