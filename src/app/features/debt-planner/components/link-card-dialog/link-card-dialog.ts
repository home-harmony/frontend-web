import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmButton } from '@spartan-ng/helm/button';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { LoanResponse } from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import { accountShortLabel } from '../../utils/loan-policy';

/** Refusals that mean the loan changed under the dialog: the page reloads it once it closes. */
const STALE_CODES: ReadonlySet<string> = new Set([
  'LOAN_ALREADY_LINKED',
  'LOAN_DELETED',
  'LOAN_NOT_ACTIVE',
]);

/** Refusals about the chosen card only: it is dropped from the list and another can be picked. */
const CARD_CODES: ReadonlySet<string> = new Set([
  'ACCOUNT_ALREADY_LINKED',
  'ACCOUNT_DELETED',
  'ACCOUNT_NOT_FOUND',
]);

/** `POST /loans/{id}/link`, mock M10: pick a credit card whose balance the loan then follows. */
@Component({
  selector: 'app-link-card-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, HlmButton, MoneyDisplay, RouterLink, TranslatePipe],
  templateUrl: './link-card-dialog.html',
})
export class LinkCardDialog {
  readonly loan = input.required<LoanResponse>();
  /** Cards the loan may link to, already filtered by `linkableCards` (`LN-22`). */
  readonly cards = input.required<readonly AccountLookupItem[]>();
  readonly closed = output<void>();
  readonly linked = output<LoanResponse>();
  /** The loan changed under the dialog (already linked, deleted, paused). */
  readonly stale = output<void>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly submitting = signal(false);
  protected readonly blocked = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  /** Cards the server refused during this dialog (taken by another loan meanwhile, or deleted). */
  private readonly refusedIds = signal<ReadonlySet<string>>(new Set());
  private readonly chosenId = signal<string | null>(null);

  protected readonly options = computed(() =>
    this.cards()
      .filter((card) => !this.refusedIds().has(card.id))
      .map((card) => ({ id: card.id, label: `${accountShortLabel(card)} (${card.currency})` })),
  );

  /** The picked card, or the first one offered. */
  protected readonly selectedId = computed(() => {
    const chosen = this.chosenId();
    const options = this.options();
    return options.some((option) => option.id === chosen) ? chosen : (options[0]?.id ?? null);
  });

  protected onSelect(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.chosenId.set(event.target.value);
    }
  }

  protected async confirm(): Promise<void> {
    const accountId = this.selectedId();
    if (this.submitting() || this.blocked() || accountId === null) {
      return;
    }
    this.submitting.set(true);
    this.errorMessage.set(null);
    try {
      this.linked.emit(await this.api.linkLoan(this.loan().id, { account_id: accountId }));
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
      if (err instanceof ApiHttpError && CARD_CODES.has(err.code)) {
        this.refusedIds.update((ids) => new Set([...ids, accountId]));
      }
      if (err instanceof ApiHttpError && STALE_CODES.has(err.code)) {
        this.blocked.set(true);
        this.stale.emit();
      }
    } finally {
      this.submitting.set(false);
    }
  }
}
