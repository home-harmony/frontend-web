import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { form, FormField, submit, validate } from '@angular/forms/signals';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmInput } from '@spartan-ng/helm/input';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { FieldError } from '../../../../shared/directives/field-error';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import type { GoalContributionResponse, GoalResponse } from '../../models/goals-dto';
import { GoalsApi } from '../../services/goals-api';
import {
  CONTRIBUTION_NOTE_MAX,
  ISO_DATE_PATTERN,
  isValidPositiveDecimal,
  newIdempotencyKey,
  todayUtcIsoDate,
} from '../../utils/goals-policy';

interface ContributionFormModel {
  amount: string;
  contributedDate: string;
  sourceAccountId: string;
  note: string;
}

const STALE_CODES: ReadonlySet<string> = new Set([
  'GOAL_NOT_FOUND',
  'GOAL_NOT_ACTIVE',
  'ACCOUNT_DELETED',
]);

/** Record goal contribution dialog (`POST /goals/{id}/contributions`, M20). */
@Component({
  selector: 'app-record-contribution-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, FieldError, FormField, HlmButton, HlmInput, TranslatePipe],
  templateUrl: './record-contribution-dialog.html',
  styleUrl: './record-contribution-dialog.css',
})
export class RecordContributionDialog {
  readonly goal = input.required<GoalResponse>();
  readonly sourceAccounts = input.required<readonly AccountLookupItem[]>();
  readonly destinationAccountLabel = input<string | null>(null);
  readonly closed = output<void>();
  readonly recorded = output<GoalContributionResponse>();
  readonly stale = output<void>();

  private readonly api = inject(GoalsApi);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly errorMessage = signal<string | null>(null);
  private idempotencyKey = newIdempotencyKey();

  private readonly model = signal<ContributionFormModel>({
    amount: '',
    contributedDate: todayUtcIsoDate(),
    sourceAccountId: '',
    note: '',
  });

  protected readonly contributionForm = form(this.model, (p) => {
    validate(p.amount, ({ value }) =>
      isValidPositiveDecimal(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.contributedDate, ({ value }) =>
      ISO_DATE_PATTERN.test(value().trim()) ? undefined : { kind: 'date' },
    );
    validate(p.note, ({ value }) =>
      value().trim().length > CONTRIBUTION_NOTE_MAX ? { kind: 'maxLength' } : undefined,
    );
  });

  protected readonly submitting = computed(() => this.contributionForm().submitting());
  protected readonly currency = computed(() => this.goal().target_amount.currency);
  protected readonly selectedSourceId = computed(() => this.contributionForm.sourceAccountId().value());

  protected readonly createsLedgerTransfer = computed(
    () => this.goal().linked_account_id !== null && this.selectedSourceId() !== '',
  );

  constructor() {
    effect(() => {
      this.goal();
      untracked(() => this.resetForGoal());
    });
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    await submit(this.contributionForm, () => this.persistContribution());
  }

  private async persistContribution(): Promise<undefined> {
    try {
      const current = this.goal();
      const raw = this.model();
      const trimmedNote = raw.note.trim();
      const result = await this.api.recordContribution(current.id, {
        amount: { amount: raw.amount.trim(), currency: current.target_amount.currency },
        contributed_date: raw.contributedDate.trim(),
        source_account_id: raw.sourceAccountId ? raw.sourceAccountId : null,
        note: trimmedNote ? trimmedNote : null,
        idempotency_key: this.idempotencyKey,
      });
      this.recorded.emit(result);
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && STALE_CODES.has(err.code)) {
        this.stale.emit();
      }
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    }
    return undefined;
  }

  private resetForGoal(): void {
    this.idempotencyKey = newIdempotencyKey();
    this.contributionForm().reset({
      amount: '',
      contributedDate: todayUtcIsoDate(),
      sourceAccountId: '',
      note: '',
    });
    this.errorMessage.set(null);
  }
}
