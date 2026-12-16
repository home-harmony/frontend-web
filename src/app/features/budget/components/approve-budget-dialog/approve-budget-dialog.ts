import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { BudgetResponse } from '../../models/budget-dto';
import { BudgetApi } from '../../services/budget-api';

/** Confirmation modal for Owner to lock a draft budget (`POST /budget/{y}/{m}/approve`). */
@Component({
  selector: 'app-approve-budget-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, TranslatePipe],
  templateUrl: './approve-budget-dialog.html',
})
export class ApproveBudgetDialog {
  readonly year = input.required<number>();
  readonly month = input.required<number>();
  readonly budget = input.required<BudgetResponse>();
  readonly closed = output<void>();
  readonly approved = output<BudgetResponse>();

  private readonly api = inject(BudgetApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async confirmApprove(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    try {
      const updated = await this.api.approve(this.year(), this.month());
      this.approved.emit(updated);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    } finally {
      this.submitting.set(false);
    }
  }
}
