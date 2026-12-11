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
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CurrencyCombobox } from '../../../../shared/components/currency-combobox/currency-combobox';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { FieldError } from '../../../../shared/directives/field-error';
import { RadioGroup } from '../../../../shared/directives/radio-group';
import type { AccountKind } from '../../../../shared/models/financial';
import type { MemberLookupItem } from '../../../../shared/models/member-lookup';
import { showFieldError } from '../../../../shared/utils/form-field';
import type {
  AccountResponse,
  CreateAccountRequest,
  UpdateAccountRequest,
} from '../../models/accounts-dto';
import { AccountsApi } from '../../services/accounts-api';
import {
  ACCOUNT_COLOR_SWATCHES,
  isValidCreditLimitInput,
  isValidDecimalInput,
  isValidLastFourInput,
} from '../../utils/account-policy';

/** The order the kind picker shows; the wire values are `ACCOUNT_KINDS` (shared/models/financial). */
const ACCOUNT_KIND_ORDER: readonly AccountKind[] = ['debit_card', 'credit_card', 'bank_account', 'cash'];

interface AccountFormModel {
  name: string;
  kind: AccountKind;
  currency: string;
  /** Monetary inputs stay decimal strings (rules §4). */
  openingBalance: string;
  creditLimit: string;
  bankName: string;
  lastFour: string;
  color: string | null;
  includedInBudget: boolean;
  ownerMemberId: string;
}

function modelFor(target: AccountResponse | null, fallbackCurrency: string): AccountFormModel {
  return {
    name: target?.name ?? '',
    kind: target?.kind ?? 'debit_card',
    currency: target?.currency ?? (fallbackCurrency || 'MDL'),
    openingBalance: target?.opening_balance.amount ?? '0.00',
    creditLimit: target?.credit_limit?.amount ?? '',
    bankName: target?.bank_name ?? '',
    lastFour: target?.last_four ?? '',
    color: target?.color ?? null,
    includedInBudget: target?.included_in_budget ?? true,
    ownerMemberId: target?.owner_member_id ?? '',
  };
}

@Component({
  selector: 'app-account-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyCombobox,
    DialogShell,
    FieldError,
    FormField,
    RadioGroup,
    HlmBadge,
    HlmButton,
    HlmInput,
    TranslatePipe,
  ],
  templateUrl: './account-form-dialog.html',
  styleUrl: './account-form-dialog.css',
})
export class AccountFormDialog {
  readonly account = input<AccountResponse | null>(null);
  readonly defaultCurrency = input('MDL');
  readonly members = input<readonly MemberLookupItem[]>([]);
  readonly canAssignOwner = input(false);
  readonly closed = output<void>();
  readonly saved = output<AccountResponse>();

  private readonly api = inject(AccountsApi);
  private readonly i18n = inject(I18nService);

  protected readonly accountKinds = ACCOUNT_KIND_ORDER;
  protected readonly colorSwatches = ACCOUNT_COLOR_SWATCHES;
  protected readonly showError = showFieldError;

  private readonly model = signal<AccountFormModel>(modelFor(null, 'MDL'));
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isEdit = computed(() => this.account() !== null);
  protected readonly effectiveKind = computed(() => this.account()?.kind ?? this.model().kind);
  protected readonly showCreditLimit = computed(() => this.effectiveKind() === 'credit_card');
  protected readonly showLastFour = computed(() => this.effectiveKind() !== 'cash');

  protected readonly accountForm: FieldTree<AccountFormModel> = form(this.model, (p) => {
    disabled(p, () => this.accountForm().submitting());
    // maxLength() also renders the native `maxlength` attribute on the bound inputs.
    maxLength(p.name, 80);
    maxLength(p.bankName, 80);
    maxLength(p.lastFour, 4);
    validate(p.name, ({ value }) => {
      const len = value().trim().length;
      return len === 0 || len > 80 ? { kind: 'name' } : undefined;
    });
    validate(p.openingBalance, ({ value }) => {
      const raw = value().trim();
      const invalid = !this.isEdit() && raw.length > 0 && !isValidDecimalInput(raw, true);
      return invalid ? { kind: 'decimal' } : undefined;
    });
    validate(p.creditLimit, ({ value }) => {
      const raw = value().trim();
      const invalid = this.showCreditLimit() && raw.length > 0 && !isValidCreditLimitInput(raw);
      return invalid ? { kind: 'decimal' } : undefined;
    });
    validate(p.lastFour, ({ value }) =>
      this.showLastFour() && !isValidLastFourInput(value()) ? { kind: 'lastFour' } : undefined,
    );
  });

  protected readonly submitting = computed(() => this.accountForm().submitting());
  protected readonly submitLabelKey = computed((): TranslationKey => {
    if (this.isEdit()) {
      return this.submitting() ? 'accountDialog.saving' : 'accountDialog.editSubmit';
    }
    return this.submitting() ? 'accountDialog.creating' : 'accountDialog.createSubmit';
  });

  constructor() {
    // Re-initialise when the edited account (or the default currency) changes.
    effect(() => {
      const next = modelFor(this.account(), this.defaultCurrency());
      untracked(() => {
        this.accountForm().reset(next);
        this.errorMessage.set(null);
      });
    });
  }

  protected kindLabelKey(kind: AccountKind): TranslationKey {
    return `accounts.kind.${kind}` as const;
  }

  protected selectKind(kind: AccountKind): void {
    if (this.isEdit()) {
      return;
    }
    this.model.update((m) => ({
      ...m,
      kind,
      creditLimit: kind === 'credit_card' ? m.creditLimit : '',
      lastFour: kind === 'cash' ? '' : m.lastFour,
    }));
    this.errorMessage.set(null);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    await submit(this.accountForm, async () => {
      try {
        const target = this.account();
        const result = target
          ? await this.api.updateAccount(target.id, this.buildUpdatePayload())
          : await this.api.createAccount(this.buildCreatePayload());
        this.saved.emit(result);
      } catch (err: unknown) {
        this.errorMessage.set(
          err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
        );
      }
      return undefined;
    });
  }

  private buildCreatePayload(): CreateAccountRequest {
    const m = this.model();
    const owner = this.canAssignOwner() ? m.ownerMemberId.trim() : '';
    return {
      ...this.buildUpdatePayload(),
      kind: m.kind,
      currency: m.currency.trim().toUpperCase(),
      opening_balance: m.openingBalance.trim() || null,
      owner_member_id: owner || null,
    };
  }

  private buildUpdatePayload(): UpdateAccountRequest {
    const m = this.model();
    return {
      name: m.name.trim(),
      credit_limit: (this.showCreditLimit() && m.creditLimit.trim()) || null,
      last_four: (this.showLastFour() && m.lastFour.trim()) || null,
      bank_name: m.bankName.trim() || null,
      color: m.color,
      included_in_budget: m.includedInBudget,
    };
  }
}
