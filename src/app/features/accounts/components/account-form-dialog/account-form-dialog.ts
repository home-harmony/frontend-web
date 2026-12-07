import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { firstValueFrom } from 'rxjs';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CurrencyCombobox } from '../../../../shared/components/currency-combobox/currency-combobox';
import type { AccountKind } from '../../../../shared/models/financial';
import type { MemberLookupItem } from '../../../../shared/models/member-lookup';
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

const ACCOUNT_KINDS: readonly AccountKind[] = [
  'debit_card',
  'credit_card',
  'bank_account',
  'cash',
] as const;

@Component({
  selector: 'app-account-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyCombobox, HlmBadge, HlmButton, HlmCardImports, HlmInput, TranslatePipe],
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

  protected readonly accountKinds = ACCOUNT_KINDS;
  protected readonly colorSwatches = ACCOUNT_COLOR_SWATCHES;

  protected readonly name = signal('');
  protected readonly kind = signal<AccountKind>('debit_card');
  protected readonly currency = signal('MDL');
  protected readonly openingBalance = signal('0.00');
  protected readonly creditLimit = signal('');
  protected readonly bankName = signal('');
  protected readonly lastFour = signal('');
  protected readonly color = signal<string | null>(null);
  protected readonly includedInBudget = signal(true);
  protected readonly ownerMemberId = signal<string>('');
  protected readonly submitted = signal(false);
  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isEdit = computed(() => this.account() !== null);
  protected readonly effectiveKind = computed(() => this.account()?.kind ?? this.kind());
  protected readonly showCreditLimit = computed(() => this.effectiveKind() === 'credit_card');
  protected readonly showLastFour = computed(() => this.effectiveKind() !== 'cash');

  protected readonly nameInvalid = computed(() => {
    const len = this.name().trim().length;
    return len === 0 || len > 80;
  });

  protected readonly openingBalanceInvalid = computed(() => {
    if (this.isEdit()) {
      return false;
    }
    const raw = this.openingBalance().trim();
    return raw.length > 0 && !isValidDecimalInput(raw, true);
  });

  protected readonly creditLimitInvalid = computed(() => {
    if (!this.showCreditLimit()) {
      return false;
    }
    const raw = this.creditLimit().trim();
    return raw.length > 0 && !isValidCreditLimitInput(raw);
  });

  protected readonly lastFourInvalid = computed(() => {
    if (!this.showLastFour()) {
      return false;
    }
    return !isValidLastFourInput(this.lastFour());
  });

  protected readonly hasValidationErrors = computed(
    () =>
      this.nameInvalid() ||
      this.openingBalanceInvalid() ||
      this.creditLimitInvalid() ||
      this.lastFourInvalid(),
  );

  constructor() {
    effect(() => {
      const target = this.account();
      const fallbackCurrency = this.defaultCurrency();
      this.resetFormFromInputs(target, fallbackCurrency);
    });
  }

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

  protected kindLabelKey(kind: AccountKind): TranslationKey {
    return `accounts.kind.${kind}` as const;
  }

  protected selectKind(kind: AccountKind): void {
    if (this.isEdit()) {
      return;
    }
    this.kind.set(kind);
    if (kind !== 'credit_card') {
      this.creditLimit.set('');
    }
    if (kind === 'cash') {
      this.lastFour.set('');
    }
    this.errorMessage.set(null);
  }

  protected onTextInput(targetSignal: { set(v: string): void }, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
      targetSignal.set(target.value);
    }
  }

  protected onBudgetToggle(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      this.includedInBudget.set(target.checked);
    }
  }

  protected selectColor(hex: string | null): void {
    this.color.set(hex);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    this.submitted.set(true);
    this.errorMessage.set(null);

    if (this.submitting() || this.hasValidationErrors()) {
      return;
    }

    this.submitting.set(true);
    try {
      const target = this.account();
      const result = target
        ? await firstValueFrom(this.api.updateAccount(target.id, this.buildUpdatePayload()))
        : await firstValueFrom(this.api.createAccount(this.buildCreatePayload()));
      this.saved.emit(result);
    } catch (err: unknown) {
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

  private resetFormFromInputs(target: AccountResponse | null, fallbackCurrency: string): void {
    this.submitted.set(false);
    this.errorMessage.set(null);

    if (!target) {
      this.name.set('');
      this.kind.set('debit_card');
      this.currency.set(fallbackCurrency || 'MDL');
      this.openingBalance.set('0.00');
      this.creditLimit.set('');
      this.bankName.set('');
      this.lastFour.set('');
      this.color.set(null);
      this.includedInBudget.set(true);
      this.ownerMemberId.set('');
      return;
    }

    this.name.set(target.name);
    this.kind.set(target.kind);
    this.currency.set(target.currency);
    this.openingBalance.set(target.opening_balance.amount);
    this.creditLimit.set(target.credit_limit?.amount ?? '');
    this.bankName.set(target.bank_name ?? '');
    this.lastFour.set(target.last_four ?? '');
    this.color.set(target.color);
    this.includedInBudget.set(target.included_in_budget);
    this.ownerMemberId.set(target.owner_member_id);
  }

  private buildCreatePayload(): CreateAccountRequest {
    const opening = this.openingBalance().trim();
    const credit = this.showCreditLimit() ? this.creditLimit().trim() : '';
    const lastFour = this.showLastFour() ? this.lastFour().trim() : '';
    const bank = this.bankName().trim();
    const owner = this.canAssignOwner() ? this.ownerMemberId().trim() : '';

    return {
      name: this.name().trim(),
      kind: this.kind(),
      currency: this.currency().trim().toUpperCase(),
      opening_balance: opening || null,
      credit_limit: credit || null,
      last_four: lastFour || null,
      bank_name: bank || null,
      color: this.color(),
      included_in_budget: this.includedInBudget(),
      owner_member_id: owner || null,
    };
  }

  private buildUpdatePayload(): UpdateAccountRequest {
    const credit = this.showCreditLimit() ? this.creditLimit().trim() : '';
    const lastFour = this.showLastFour() ? this.lastFour().trim() : '';
    const bank = this.bankName().trim();

    return {
      name: this.name().trim(),
      credit_limit: credit || null,
      last_four: lastFour || null,
      bank_name: bank || null,
      color: this.color(),
      included_in_budget: this.includedInBudget(),
    };
  }
}
