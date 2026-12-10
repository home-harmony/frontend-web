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
import { HlmInput } from '@spartan-ng/helm/input';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import type { LoanKindResponse } from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import { isValidLoanText, LOAN_TEXT_MAX_LENGTH, loanKindLabel } from '../../utils/loan-policy';

/** Loan kinds dialog, mock M3: system kinds read-only, family kinds create / rename / delete. */
@Component({
  selector: 'app-loan-kinds-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, HlmInput, TranslatePipe],
  templateUrl: './loan-kinds-dialog.html',
})
export class LoanKindsDialog {
  readonly kinds = input<readonly LoanKindResponse[]>([]);
  /** Non-deleted loans per `loan_kind_id`. */
  readonly usage = input<ReadonlyMap<string, number>>(new Map());
  readonly canManage = input(false);
  readonly closed = output<void>();
  /** A kind was created, renamed or deleted (or found gone): the caller reloads the list. */
  readonly changed = output<void>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly maxLength = LOAN_TEXT_MAX_LENGTH;
  protected readonly draft = signal('');
  protected readonly editingId = signal<string | null>(null);
  protected readonly renameDraft = signal('');
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly systemKinds = computed(() => {
    const t = (key: TranslationKey): string => this.i18n.t(key);
    return this.kinds()
      .filter((kind) => kind.is_system)
      .map((kind) => ({ id: kind.id, label: loanKindLabel(kind, t) }));
  });

  protected readonly familyKinds = computed(() =>
    this.kinds()
      .filter((kind) => !kind.is_system && kind.deleted_at === null)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((kind) => ({ ...kind, uses: this.usage().get(kind.id) ?? 0 })),
  );

  protected readonly canAdd = computed(() => isValidLoanText(this.draft()) && !this.busy());
  protected readonly canSaveRename = computed(
    () => isValidLoanText(this.renameDraft()) && !this.busy(),
  );

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected startRename(kind: LoanKindResponse): void {
    this.errorMessage.set(null);
    this.editingId.set(kind.id);
    this.renameDraft.set(kind.name);
  }

  protected cancelRename(): void {
    this.editingId.set(null);
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canAdd()) {
      return;
    }
    const name = this.draft().trim();
    if (await this.run(() => this.api.createLoanKind({ name }))) {
      this.draft.set('');
    }
  }

  protected async saveRename(kindId: string): Promise<void> {
    if (!this.canSaveRename()) {
      return;
    }
    const name = this.renameDraft().trim();
    if (await this.run(() => this.api.renameLoanKind(kindId, { name }))) {
      this.editingId.set(null);
    }
  }

  protected async remove(kindId: string): Promise<void> {
    if (this.busy()) {
      return;
    }
    await this.run(() => this.api.deleteLoanKind(kindId));
  }

  /** Runs one write; returns whether it succeeded. A kind found deleted still refreshes the list. */
  private async run(write: () => Promise<unknown>): Promise<boolean> {
    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      await write();
      this.changed.emit();
      return true;
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && err.code === 'LOAN_KIND_DELETED') {
        this.editingId.set(null);
        this.changed.emit();
      }
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
