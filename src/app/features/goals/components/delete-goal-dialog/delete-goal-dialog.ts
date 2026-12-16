import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { GoalResponse } from '../../models/goals-dto';
import { GoalsApi } from '../../services/goals-api';

/** Soft-delete confirmation (`DELETE /goals/{id}`, M20). */
@Component({
  selector: 'app-delete-goal-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, TranslatePipe],
  templateUrl: './delete-goal-dialog.html',
})
export class DeleteGoalDialog {
  readonly goal = input.required<GoalResponse>();
  readonly closed = output<void>();
  readonly deleted = output<string>();

  private readonly api = inject(GoalsApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async confirmDelete(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    const id = this.goal().id;
    try {
      await this.api.delete(id);
      this.deleted.emit(id);
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && err.code === 'GOAL_NOT_FOUND') {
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
