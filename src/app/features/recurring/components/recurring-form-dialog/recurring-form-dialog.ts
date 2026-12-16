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
import { knownWireValue } from '../../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CurrencyCombobox } from '../../../../shared/components/currency-combobox/currency-combobox';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { FieldError } from '../../../../shared/directives/field-error';
import { RadioGroup } from '../../../../shared/directives/radio-group';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { CategoryLookupItem } from '../../../../shared/models/category-lookup';
import type { LoanLookupItem } from '../../../../shared/models/loan-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import {
  type CreateRecurringPaymentRequest,
  PAYMENT_FREQUENCIES,
  type PaymentFrequency,
  RECURRING_KINDS,
  type RecurringKind,
  type RecurringPaymentResponse,
  type UpdateRecurringPaymentRequest,
} from '../../models/recurring-dto';
import { RecurringApi } from '../../services/recurring-api';
import {
  buildFrequencyConfig,
  eligibleAccountsForRecurring,
  eligibleExpenseCategories,
  eligibleLoansForInsurance,
  isValidPositiveDecimal,
  parseAnchorMonth,
  parseRecurringDueDay,
  RECURRING_NAME_MAX,
  RECURRING_NOTES_MAX,
} from '../../utils/recurring-policy';

interface RecurringFormModel {
  name: string;
  kind: RecurringKind;
  currency: string;
  amount: string;
  isVariableAmount: boolean;
  frequency: PaymentFrequency;
  dueDayMode: 'day' | 'last';
  dueDay: string;
  anchorMonth: string;
  paymentAccountId: string;
  categoryId: string;
  linkedLoanId: string;
  isActive: boolean;
  notes: string;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

function modelFor(
  item: RecurringPaymentResponse | null,
  fallbackCurrency: string,
): RecurringFormModel {
  const cfg = item?.frequency_config ?? null;
  const dueDayMode = cfg?.due_day === 'last' ? 'last' : 'day';
  const dueDay = typeof cfg?.due_day === 'number' ? String(cfg.due_day) : '1';
  const anchorMonth = cfg?.anchor_month ? String(cfg.anchor_month) : '1';

  return {
    name: item?.name ?? '',
    kind: (item && knownWireValue(RECURRING_KINDS, item.kind)) ?? 'utility',
    currency: item?.amount.currency ?? (fallbackCurrency || 'MDL'),
    amount: item?.amount.amount ?? '',
    isVariableAmount: item?.is_variable_amount ?? false,
    frequency: (item && knownWireValue(PAYMENT_FREQUENCIES, item.frequency)) ?? 'monthly',
    dueDayMode,
    dueDay,
    anchorMonth,
    paymentAccountId: item?.payment_account_id ?? '',
    categoryId: item?.category_id ?? '',
    linkedLoanId: item?.linked_loan_id ?? '',
    isActive: item?.is_active ?? true,
    notes: item?.notes ?? '',
  };
}

/** Create (`POST /recurring`) or edit (`PUT /recurring/{id}`) dialog, mock M15. */
@Component({
  selector: 'app-recurring-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyCombobox,
    DialogShell,
    FieldError,
    FormField,
    HlmBadge,
    HlmButton,
    HlmInput,
    RadioGroup,
    TranslatePipe,
  ],
  templateUrl: './recurring-form-dialog.html',
  styleUrl: './recurring-form-dialog.css',
})
export class RecurringFormDialog {
  readonly item = input<RecurringPaymentResponse | null>(null);
  readonly fallbackCurrency = input<string>('MDL');
  readonly accounts = input.required<readonly AccountLookupItem[]>();
  readonly categories = input.required<readonly CategoryLookupItem[]>();
  readonly loans = input<readonly LoanLookupItem[]>([]);
  readonly closed = output<void>();
  readonly saved = output<RecurringPaymentResponse>();

  private readonly api = inject(RecurringApi);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly kinds = RECURRING_KINDS;
  protected readonly frequencies = PAYMENT_FREQUENCIES;
  protected readonly months = MONTHS;
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isEdit = computed(() => this.item() !== null);

  private readonly model = signal<RecurringFormModel>(modelFor(null, 'MDL'));

  protected readonly recurringForm = form(this.model, (p) => {
    disabled(p.currency, () => this.isEdit());
    validate(p.name, ({ value }) => this.validateName(value()));
    validate(p.amount, ({ value }) =>
      isValidPositiveDecimal(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.dueDay, ({ value, valueOf }) =>
      valueOf(p.frequency) === 'irregular' ||
      valueOf(p.dueDayMode) === 'last' ||
      parseRecurringDueDay(value()) !== null
        ? undefined
        : { kind: 'dueDay' },
    );
    validate(p.anchorMonth, ({ value, valueOf }) => {
      const freq = valueOf(p.frequency);
      return (freq !== 'quarterly' && freq !== 'annual') || parseAnchorMonth(value()) !== null
        ? undefined
        : { kind: 'anchorMonth' };
    });
    validate(p.paymentAccountId, ({ value }) =>
      value().trim().length > 0 ? undefined : { kind: 'required' },
    );
    validate(p.categoryId, ({ value }) =>
      value().trim().length > 0 ? undefined : { kind: 'required' },
    );
    validate(p.notes, ({ value }) =>
      value().trim().length > RECURRING_NOTES_MAX ? { kind: 'maxLength' } : undefined,
    );
  });

  protected readonly submitting = computed(() => this.recurringForm().submitting());
  protected readonly currentKind = computed(() => this.recurringForm.kind().value());
  protected readonly currentCurrency = computed(() => this.recurringForm.currency().value());
  protected readonly currentFrequency = computed(() => this.recurringForm.frequency().value());
  protected readonly currentDueDayMode = computed(() => this.recurringForm.dueDayMode().value());

  protected readonly showSchedule = computed(() => this.currentFrequency() !== 'irregular');
  protected readonly showAnchorMonth = computed(() => {
    const freq = this.currentFrequency();
    return freq === 'quarterly' || freq === 'annual';
  });
  protected readonly showLinkedLoan = computed(() => this.currentKind() === 'insurance');

  protected readonly accountOptions = computed(() =>
    eligibleAccountsForRecurring(
      this.accounts(),
      this.currentCurrency(),
      this.item()?.payment_account_id,
    ),
  );

  protected readonly categoryOptions = computed(() =>
    eligibleExpenseCategories(this.categories(), this.item()?.category_id),
  );

  protected readonly loanOptions = computed(() =>
    eligibleLoansForInsurance(this.loans(), this.currentCurrency(), this.item()?.linked_loan_id),
  );

  protected readonly nameErrorKey = computed((): TranslationKey => {
    const kinds = this.recurringForm.name().errors().map((err) => err.kind);
    return kinds.includes('maxLength') ? 'recurringForm.nameTooLong' : 'recurringForm.nameRequired';
  });

  protected readonly submitLabelKey = computed((): TranslationKey => {
    if (this.submitting()) {
      return 'recurringForm.saving';
    }
    return this.isEdit() ? 'recurringForm.save' : 'recurringForm.create';
  });

  constructor() {
    effect(() => {
      const next = modelFor(this.item(), this.fallbackCurrency());
      untracked(() => this.resetToModel(next));
    });
    effect(() => {
      const kind = this.currentKind();
      untracked(() => this.clearLoanLinkUnlessInsurance(kind));
    });
    effect(() => {
      const accounts = this.accountOptions();
      const loans = this.loanOptions();
      untracked(() => this.reconcileSelectionsForCurrency(accounts, loans));
    });
  }

  protected kindLabelKey(kind: RecurringKind): TranslationKey {
    return `recurring.kind.${kind}` as const;
  }

  protected frequencyLabelKey(freq: PaymentFrequency): TranslationKey {
    return `recurring.frequency.${freq}` as const;
  }

  protected monthLabelKey(month: (typeof MONTHS)[number]): TranslationKey {
    return `recurring.month.${month}` as const;
  }

  protected setDueDayMode(mode: 'day' | 'last'): void {
    this.model.update((m) => ({ ...m, dueDayMode: mode }));
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    await submit(this.recurringForm, () => this.persistRecurring());
  }

  private async persistRecurring(): Promise<undefined> {
    try {
      const target = this.item();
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

  private validateName(value: string): { kind: string } | undefined {
    const len = value.trim().length;
    if (len === 0) {
      return { kind: 'required' };
    }
    return len > RECURRING_NAME_MAX ? { kind: 'maxLength' } : undefined;
  }

  private resetToModel(next: RecurringFormModel): void {
    this.recurringForm().reset(next);
    this.errorMessage.set(null);
  }

  private clearLoanLinkUnlessInsurance(kind: RecurringKind): void {
    if (kind !== 'insurance' && this.model().linkedLoanId !== '') {
      this.model.update((m) => ({ ...m, linkedLoanId: '' }));
    }
  }

  private reconcileSelectionsForCurrency(
    accounts: readonly AccountLookupItem[],
    loans: readonly LoanLookupItem[],
  ): void {
    const current = this.model();
    const keepAcc = current.paymentAccountId === '' || accounts.some((a) => a.id === current.paymentAccountId);
    const keepLoan = current.linkedLoanId === '' || loans.some((l) => l.id === current.linkedLoanId);
    if (keepAcc && keepLoan) {
      return;
    }
    this.model.update((m) => ({
      ...m,
      paymentAccountId: keepAcc ? m.paymentAccountId : '',
      linkedLoanId: keepLoan ? m.linkedLoanId : '',
    }));
  }

  private buildCreatePayload(): CreateRecurringPaymentRequest {
    const raw = this.model();
    const trimmedNotes = raw.notes.trim();
    const frequencyConfig = buildFrequencyConfig(
      raw.frequency,
      raw.dueDayMode,
      raw.dueDay,
      raw.anchorMonth,
    );
    return {
      name: raw.name.trim(),
      kind: raw.kind,
      amount: { amount: raw.amount.trim(), currency: raw.currency },
      is_variable_amount: raw.isVariableAmount,
      frequency: raw.frequency,
      frequency_config: frequencyConfig,
      payment_account_id: raw.paymentAccountId,
      category_id: raw.categoryId,
      linked_loan_id: raw.kind === 'insurance' && raw.linkedLoanId ? raw.linkedLoanId : null,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
    };
  }

  private buildUpdatePayload(): UpdateRecurringPaymentRequest {
    return {
      ...this.buildCreatePayload(),
      is_active: this.model().isActive,
    };
  }
}
