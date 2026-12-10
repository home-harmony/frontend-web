import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { AccountBadge } from '../../../../shared/components/account-badge/account-badge';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import type { AccountResponse } from '../../models/accounts-dto';
import { AccountsApi } from '../../services/accounts-api';

@Component({
  selector: 'app-delete-account-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AccountBadge, DialogShell, HlmButton, TranslatePipe],
  templateUrl: './delete-account-dialog.html',
})
export class DeleteAccountDialog {
  readonly account = input.required<AccountResponse>();
  readonly closed = output<void>();
  readonly deleted = output<string>();

  private readonly api = inject(AccountsApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async confirmDelete(): Promise<void> {
    if (this.submitting()) {
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    const accountId = this.account().id;

    try {
      await this.api.deleteAccount(accountId);
      this.deleted.emit(accountId);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    } finally {
      this.submitting.set(false);
    }
  }
}
