import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { firstValueFrom } from 'rxjs';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { TransactionResponse } from '../../models/ledger-dto';
import { LedgerApi } from '../../services/ledger-api';

export interface DeleteTransactionOutcome {
  readonly id: string;
  readonly alreadyDeleted: boolean;
}

@Component({
  selector: 'app-delete-transaction-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButton, HlmCardImports, MoneyDisplay, TranslatePipe],
  templateUrl: './delete-transaction-dialog.html',
  styleUrl: './delete-transaction-dialog.css',
})
export class DeleteTransactionDialog {
  readonly transaction = input.required<TransactionResponse>();
  readonly closed = output<void>();
  readonly deleted = output<DeleteTransactionOutcome>();

  private readonly api = inject(LedgerApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.submitting()) {
      this.closeDialog();
    }
  }

  protected onBackdropClose(): void {
    if (!this.submitting()) {
      this.closeDialog();
    }
  }

  protected async confirmDelete(): Promise<void> {
    if (this.submitting()) {
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    const id = this.transaction().id;

    try {
      await firstValueFrom(this.api.deleteTransaction(id));
      this.deleted.emit({ id, alreadyDeleted: false });
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && err.code === 'TRANSACTION_DELETED') {
        this.deleted.emit({ id, alreadyDeleted: true });
        return;
      }
      const message =
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err);
      this.errorMessage.set(message);
    } finally {
      this.submitting.set(false);
    }
  }

  protected closeDialog(): void {
    this.closed.emit();
  }
}
