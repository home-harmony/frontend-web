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
import {
  disabled,
  type FieldTree,
  form,
  FormField,
  maxLength,
  submit,
  validate,
} from '@angular/forms/signals';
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
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import {
  LOAN_STATUSES,
  type LoanKindResponse,
  type LoanResponse,
  type LoanStatus,
  type RegisterLoanRequest,
  type UpdateLoanRequest,
} from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import {
  accountShortLabel,
  dayOfIsoDate,
  isDueDayConsistent,
  isLinkableKind,
  isValidLoanText,
  isValidPositiveAmount,
  isValidRatePercent,
  linkableCards,
  LOAN_TEXT_MAX_LENGTH,
  loanKindLabel,
  parseDueDay,
} from '../../utils/loan-policy';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface LoanFormModel {
  kindId: string;
  name: string;
  lender: string;
  currency: string;
  /** Monetary and rate inputs stay decimal strings (rules §4). */
  principal: string;
  currentBalance: string;
  ratePercent: string;
  monthlyPayment: string;
  nextPaymentDate: string;
  /** Blank lets the server derive it from `nextPaymentDate` (`LN-49`). */
  dueDay: string;
  openedDate: string;
  expectedPayoff: string;
  status: LoanStatus;
  /** Card to link on register (`LN-57`); `''` registers a manual loan. */
  linkedAccountId: string;
}

export interface LoanKindOption {
  readonly id: string;
  readonly label: string;
  readonly deleted: boolean;
}

function modelFor(loan: LoanResponse | null, fallbackCurrency: string): LoanFormModel {
  return {
    kindId: loan?.loan_kind_id ?? '',
    name: loan?.name ?? '',
    lender: loan?.lender ?? '',
    currency: loan?.principal.currency ?? (fallbackCurrency || 'MDL'),
    principal: loan?.principal.amount ?? '',
    currentBalance: loan?.current_balance.amount ?? '',
    ratePercent: loan?.annual_interest_rate_percent ?? '',
    monthlyPayment: loan?.monthly_payment.amount ?? '',
    nextPaymentDate: loan?.next_payment_date ?? '',
    dueDay: loan ? String(loan.payment_due_day) : '',
    openedDate: loan?.opened_date ?? '',
    expectedPayoff: loan?.expected_payoff_date ?? '',
    // The pages offer editing only for a known status (`hasKnownStatus`); `active` is the register default.
    status: (loan && knownWireValue(LOAN_STATUSES, loan.status)) ?? 'active',
    linkedAccountId: '',
  };
}

/** Register (`POST /loans`) or edit (`PUT /loans/{id}`) dialog, mock M2. */
@Component({
  selector: 'app-loan-form-dialog',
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
  templateUrl: './loan-form-dialog.html',
  styleUrl: './loan-form-dialog.css',
})
export class LoanFormDialog {
  readonly loan = input<LoanResponse | null>(null);
  /** Every kind the family can see, deleted ones included (`include_deleted=true`). */
  readonly kinds = input<readonly LoanKindResponse[]>([]);
  readonly defaultCurrency = input('MDL');
  /**
   * The family's accounts, for the card picker (M9) and the linked card's name; `null` when the caller
   * cannot list accounts, which hides the picker.
   */
  readonly accounts = input<readonly AccountLookupItem[] | null>(null);
  /** The family's loans, so a card another loan uses is not offered (`LN-22`). */
  readonly loans = input<readonly LoanResponse[]>([]);
  readonly closed = output<void>();
  readonly saved = output<LoanResponse>();

  private readonly api = inject(DebtApi);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;

  private readonly model = signal<LoanFormModel>(modelFor(null, 'MDL'));
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isEdit = computed(() => this.loan() !== null);
  protected readonly isPaidOff = computed(() => this.loan()?.status === 'paid_off');
  /** Edit of a linked loan: kind locked, balance derived (`LN-24`). */
  protected readonly isLinked = computed(() => (this.loan()?.linked_account_id ?? null) !== null);

  /** The kind a linked loan is locked to, translated like the select's options. */
  protected readonly lockedKindLabel = computed(() => {
    const kindId = this.loan()?.loan_kind_id;
    return this.kindOptions().find((option) => option.id === kindId)?.label ?? this.loan()?.loan_kind_name ?? '';
  });

  /** Name of the card a linked loan follows. */
  protected readonly linkedCardLabel = computed(() => {
    const id = this.loan()?.linked_account_id ?? null;
    const card = id === null ? undefined : this.accounts()?.find((account) => account.id === id);
    return card ? accountShortLabel(card) : this.i18n.t('loanDetail.unknownAccount');
  });

  /** Register only: the chosen kind is the system `credit_card` kind and accounts are known. */
  protected readonly showCardPicker = computed(() => {
    if (this.isEdit() || this.accounts() === null) {
      return false;
    }
    const kindId = this.model().kindId;
    return isLinkableKind(this.kinds().find((kind) => kind.id === kindId));
  });

  /** Cards in the chosen currency that no other loan uses. */
  protected readonly cardOptions = computed(() =>
    linkableCards(
      this.accounts() ?? [],
      this.loans(),
      this.model().currency.trim().toUpperCase(),
    ).map((account) => ({ id: account.id, label: accountShortLabel(account), currency: account.currency })),
  );

  /** Registering and linking in one step: the balance is then derived, not entered (`LN-57`). */
  protected readonly isLinking = computed(
    () =>
      this.showCardPicker() &&
      this.cardOptions().some((option) => option.id === this.model().linkedAccountId),
  );

  /**
   * Deleted kinds cannot be chosen, but a loan that already uses one keeps showing it (`LN-05`).
   * System kinds come first in their seeded order, then family kinds by name.
   */
  protected readonly kindOptions = computed<readonly LoanKindOption[]>(() => {
    const currentKindId = this.loan()?.loan_kind_id ?? null;
    const t = (key: TranslationKey): string => this.i18n.t(key);
    const visible = this.kinds().filter(
      (kind) => kind.deleted_at === null || kind.id === currentKindId,
    );
    const system = visible.filter((kind) => kind.is_system);
    const family = visible
      .filter((kind) => !kind.is_system)
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...system, ...family].map((kind) => ({
      id: kind.id,
      label: loanKindLabel(kind, t),
      deleted: kind.deleted_at !== null,
    }));
  });

  protected readonly loanForm: FieldTree<LoanFormModel> = form(this.model, (p) => {
    disabled(p, () => this.loanForm().submitting());
    maxLength(p.name, LOAN_TEXT_MAX_LENGTH);
    maxLength(p.lender, LOAN_TEXT_MAX_LENGTH);
    validate(p.kindId, ({ value }) => (value() ? undefined : { kind: 'required' }));
    validate(p.name, ({ value }) => (isValidLoanText(value()) ? undefined : { kind: 'name' }));
    validate(p.lender, ({ value }) =>
      value().trim() && !isValidLoanText(value()) ? { kind: 'lender' } : undefined,
    );
    validate(p.principal, ({ value }) =>
      !this.isEdit() && !isValidPositiveAmount(value()) ? { kind: 'amount' } : undefined,
    );
    validate(p.currentBalance, ({ value }) =>
      !this.isEdit() && !this.isLinking() && !isValidPositiveAmount(value())
        ? { kind: 'amount' }
        : undefined,
    );
    validate(p.ratePercent, ({ value }) =>
      isValidRatePercent(value()) ? undefined : { kind: 'rate' },
    );
    validate(p.monthlyPayment, ({ value }) =>
      isValidPositiveAmount(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.nextPaymentDate, ({ value }) =>
      ISO_DATE.test(value()) ? undefined : { kind: 'date' },
    );
    validate(p.openedDate, ({ value }) =>
      !this.isEdit() && !ISO_DATE.test(value()) ? { kind: 'date' } : undefined,
    );
    validate(p.dueDay, ({ value, valueOf }) => {
      const day = parseDueDay(value());
      if (day === 'invalid') {
        return { kind: 'dueDay' };
      }
      return day !== null && !isDueDayConsistent(valueOf(p.nextPaymentDate), day)
        ? { kind: 'dueDayMismatch' }
        : undefined;
    });
  });

  protected readonly submitting = computed(() => this.loanForm().submitting());

  /** Day the server will use when the due-day input is left blank. */
  protected readonly derivedDueDay = computed(() => {
    const day = dayOfIsoDate(this.loanForm.nextPaymentDate().value());
    return day === null ? '' : String(day);
  });

  protected readonly dueDayErrorKey = computed((): TranslationKey => {
    const kinds = this.loanForm.dueDay().errors().map((error) => error.kind);
    return kinds.includes('dueDayMismatch') ? 'loanDialog.dueDayMismatch' : 'loanDialog.dueDayInvalid';
  });

  protected readonly submitLabelKey = computed((): TranslationKey => {
    if (this.isEdit()) {
      return this.submitting() ? 'loanDialog.saving' : 'loanDialog.editSubmit';
    }
    if (this.submitting()) {
      return 'loanDialog.registering';
    }
    return this.isLinking() ? 'loanDialog.registerLinkSubmit' : 'loanDialog.registerSubmit';
  });

  protected readonly principalLabelKey = computed(
    (): TranslationKey =>
      this.isLinking() || this.isLinked() ? 'loanDialog.principalCardLabel' : 'loanDialog.principalLabel',
  );

  constructor() {
    effect(() => {
      const next = modelFor(this.loan(), this.defaultCurrency());
      untracked(() => {
        this.loanForm().reset(next);
        this.errorMessage.set(null);
      });
    });
  }

  protected statusLabelKey(status: LoanStatus): TranslationKey {
    return `debt.status.${status}` as const;
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    await submit(this.loanForm, async () => {
      try {
        const target = this.loan();
        const result = target
          ? await this.api.updateLoan(target.id, this.buildUpdatePayload(target))
          : await this.api.registerLoan(this.buildRegisterPayload());
        this.saved.emit(result);
      } catch (err: unknown) {
        this.errorMessage.set(
          err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
        );
      }
      return undefined;
    });
  }

  private buildRegisterPayload(): RegisterLoanRequest {
    const m = this.model();
    const currency = m.currency.trim().toUpperCase();
    const money = (amount: string): { amount: string; currency: string } => ({
      amount: amount.trim(),
      currency,
    });
    // A linked loan's balance is derived, so `current_balance` must be absent (`LN-57`).
    const balance = this.isLinking()
      ? { linked_account_id: m.linkedAccountId }
      : { current_balance: money(m.currentBalance) };
    return {
      name: m.name.trim(),
      lender: m.lender.trim() || null,
      loan_kind_id: m.kindId,
      principal: money(m.principal),
      ...balance,
      annual_interest_rate_percent: m.ratePercent.trim(),
      monthly_payment: money(m.monthlyPayment),
      next_payment_date: m.nextPaymentDate,
      payment_due_day: this.dueDayValue(),
      opened_date: m.openedDate,
      expected_payoff_date: m.expectedPayoff || null,
    };
  }

  private buildUpdatePayload(target: LoanResponse): UpdateLoanRequest {
    const m = this.model();
    return {
      name: m.name.trim(),
      lender: m.lender.trim() || null,
      loan_kind_id: m.kindId,
      annual_interest_rate_percent: m.ratePercent.trim(),
      monthly_payment: { amount: m.monthlyPayment.trim(), currency: target.principal.currency },
      next_payment_date: m.nextPaymentDate,
      payment_due_day: this.dueDayValue(),
      expected_payoff_date: m.expectedPayoff || null,
      // `paid_off` can be neither set nor left through `PUT` (`LN-08`).
      status: target.status === 'paid_off' ? 'paid_off' : m.status,
    };
  }

  private dueDayValue(): number | null {
    const day = parseDueDay(this.model().dueDay);
    return day === 'invalid' ? null : day;
  }
}
