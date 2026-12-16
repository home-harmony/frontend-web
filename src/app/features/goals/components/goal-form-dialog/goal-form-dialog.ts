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
import { disabled, form, FormField, submit, validate } from '@angular/forms/signals';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmInput } from '@spartan-ng/helm/input';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CurrencyCombobox } from '../../../../shared/components/currency-combobox/currency-combobox';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { FieldError } from '../../../../shared/directives/field-error';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import type {
  CreateGoalRequest,
  GoalResponse,
  UpdateGoalRequest,
} from '../../models/goals-dto';
import { GoalsApi } from '../../services/goals-api';
import {
  eligibleGoalAccounts,
  GOAL_ICON_MAX,
  GOAL_NAME_MAX,
  HEX_COLOR_PATTERN,
  ISO_DATE_PATTERN,
  isValidPositiveDecimal,
} from '../../utils/goals-policy';

interface GoalFormModel {
  name: string;
  currency: string;
  targetAmount: string;
  targetDate: string;
  linkedAccountId: string;
  color: string;
  icon: string;
  cancelGoal: boolean;
}

/** Create (`POST /goals`) or edit (`PUT /goals/{id}`) dialog, mock M20. */
@Component({
  selector: 'app-goal-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyCombobox,
    DialogShell,
    FieldError,
    FormField,
    HlmBadge,
    HlmButton,
    HlmInput,
    TranslatePipe,
  ],
  templateUrl: './goal-form-dialog.html',
  styleUrl: './goal-form-dialog.css',
})
export class GoalFormDialog {
  readonly goal = input<GoalResponse | null>(null);
  readonly fallbackCurrency = input<string>('MDL');
  readonly accounts = input.required<readonly AccountLookupItem[]>();
  readonly closed = output<void>();
  readonly saved = output<GoalResponse>();

  private readonly api = inject(GoalsApi);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly isEdit = computed(() => this.goal() !== null);
  protected readonly canCancelGoal = computed(() => {
    const current = this.goal();
    return current !== null && current.status !== 'cancelled';
  });

  private readonly model = signal<GoalFormModel>(this.modelFor(null, 'MDL'));
  protected readonly goalForm = form(this.model, (p) => {
    disabled(p.currency, () => this.isEdit());
    validate(p.name, ({ value }) => this.validateName(value()));
    validate(p.targetAmount, ({ value }) =>
      isValidPositiveDecimal(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.targetDate, ({ value }) => {
      const trimmed = value().trim();
      return !trimmed || ISO_DATE_PATTERN.test(trimmed) ? undefined : { kind: 'date' };
    });
    validate(p.color, ({ value }) => {
      const trimmed = value().trim();
      return !trimmed || HEX_COLOR_PATTERN.test(trimmed) ? undefined : { kind: 'color' };
    });
    validate(p.icon, ({ value }) =>
      value().trim().length > GOAL_ICON_MAX ? { kind: 'maxLength' } : undefined,
    );
  });

  protected readonly submitting = computed(() => this.goalForm().submitting());
  protected readonly currentCurrency = computed(() => this.goalForm.currency().value());

  protected readonly accountOptions = computed(() =>
    eligibleGoalAccounts(this.accounts(), this.currentCurrency(), this.goal()?.linked_account_id),
  );

  protected readonly nameErrorKey = computed((): TranslationKey => {
    const kinds = this.goalForm.name().errors().map((err) => err.kind);
    return kinds.includes('maxLength') ? 'goalForm.nameTooLong' : 'goalForm.nameRequired';
  });

  protected readonly submitLabelKey = computed((): TranslationKey => {
    if (this.submitting()) {
      return 'goalForm.saving';
    }
    return this.isEdit() ? 'goalForm.save' : 'goalForm.create';
  });

  constructor() {
    effect(() => {
      const next = this.modelFor(this.goal(), this.fallbackCurrency());
      untracked(() => this.resetToModel(next));
    });
    effect(() => {
      const options = this.accountOptions();
      untracked(() => this.reconcileAccountSelection(options));
    });
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    await submit(this.goalForm, () => this.persistGoal());
  }

  private async persistGoal(): Promise<undefined> {
    try {
      const target = this.goal();
      const saved = target
        ? await this.api.update(target.id, this.buildUpdatePayload())
        : await this.api.create(this.buildCreatePayload());
      this.saved.emit(saved);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    }
    return undefined;
  }

  private buildCreatePayload(): CreateGoalRequest {
    const raw = this.model();
    const targetDate = raw.targetDate.trim();
    const color = raw.color.trim();
    const icon = raw.icon.trim();
    return {
      name: raw.name.trim(),
      target_amount: { amount: raw.targetAmount.trim(), currency: raw.currency },
      target_date: targetDate ? targetDate : null,
      linked_account_id: raw.linkedAccountId ? raw.linkedAccountId : null,
      color: color ? color : null,
      icon: icon ? icon : null,
    };
  }

  private buildUpdatePayload(): UpdateGoalRequest {
    const base = this.buildCreatePayload();
    return this.model().cancelGoal ? { ...base, status: 'cancelled' } : base;
  }

  private validateName(value: string): { kind: string } | undefined {
    const len = value.trim().length;
    if (len === 0) {
      return { kind: 'required' };
    }
    return len > GOAL_NAME_MAX ? { kind: 'maxLength' } : undefined;
  }

  private resetToModel(next: GoalFormModel): void {
    this.goalForm().reset(next);
    this.errorMessage.set(null);
  }

  private reconcileAccountSelection(options: readonly AccountLookupItem[]): void {
    if (this.accounts().length === 0) {
      return;
    }
    const currentId = this.model().linkedAccountId;
    if (currentId !== '' && !options.some((a) => a.id === currentId)) {
      this.model.update((m) => ({ ...m, linkedAccountId: '' }));
    }
  }

  private modelFor(goal: GoalResponse | null, fallbackCurrency: string): GoalFormModel {
    return {
      name: goal?.name ?? '',
      currency: goal?.target_amount.currency ?? (fallbackCurrency || 'MDL'),
      targetAmount: goal?.target_amount.amount ?? '',
      targetDate: goal?.target_date ?? '',
      linkedAccountId: goal?.linked_account_id ?? '',
      color: goal?.color ?? '',
      icon: goal?.icon ?? '',
      cancelGoal: false,
    };
  }
}
