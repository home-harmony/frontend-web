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
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type {
  AmendTransactionResponse,
  CategoryResponse,
  CreatableTransactionKind,
  CreateTransactionRequest,
  TransactionResponse,
} from '../../models/ledger-dto';
import { LedgerApi } from '../../services/ledger-api';
import {
  filterAccountsForTxLeg,
  fromDateTimeInputToUtcIso,
  generateIdempotencyKey,
  isCrossCurrencyTransfer,
  isPositiveDecimalString,
  parseTagsInput,
  targetCategoryKindForTx,
  toUtcDateTimeInputValue,
} from '../../utils/ledger-policy';

const CREATABLE_KINDS: readonly CreatableTransactionKind[] = [
  'expense',
  'income',
  'transfer',
  'cash_withdrawal',
] as const;

@Component({
  selector: 'app-transaction-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmBadge, HlmButton, HlmCardImports, HlmInput, MoneyDisplay, TranslatePipe],
  templateUrl: './transaction-form-dialog.html',
  styleUrl: './transaction-form-dialog.css',
})
export class TransactionFormDialog {
  readonly original = input<TransactionResponse | null>(null);
  readonly accounts = input.required<readonly AccountLookupItem[]>();
  readonly categories = input.required<readonly CategoryResponse[]>();
  readonly activeMemberId = input<string | null>(null);
  readonly canRecordAny = input(false);
  readonly defaultAccountId = input<string | null>(null);
  readonly closed = output<void>();
  readonly recorded = output<TransactionResponse>();
  readonly amended = output<AmendTransactionResponse>();
  readonly deletedStale = output<void>();

  private readonly api = inject(LedgerApi);
  private readonly i18n = inject(I18nService);

  private rotateKeyOnNextEdit = false;

  protected readonly creatableKinds = CREATABLE_KINDS;
  protected readonly kind = signal<CreatableTransactionKind>('expense');
  protected readonly sourceAccountId = signal('');
  protected readonly destinationAccountId = signal('');
  protected readonly amount = signal('');
  protected readonly destinationAmount = signal('');
  protected readonly categoryId = signal('');
  protected readonly occurredAtLocal = signal('');
  protected readonly description = signal('');
  protected readonly tagsText = signal('');
  protected readonly idempotencyKey = signal(generateIdempotencyKey());
  protected readonly submitted = signal(false);
  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly isAmend = computed(() => this.original() !== null);
  protected readonly showSource = computed(() => this.kind() !== 'income');
  protected readonly showDestination = computed(() => this.kind() !== 'expense');
  protected readonly categoryRequired = computed(
    () => this.kind() === 'expense' || this.kind() === 'income',
  );

  protected readonly sourceAccounts = computed(() =>
    filterAccountsForTxLeg(
      this.accounts(),
      this.kind(),
      'source',
      this.activeMemberId(),
      this.canRecordAny(),
    ),
  );

  protected readonly destinationAccounts = computed(() =>
    filterAccountsForTxLeg(
      this.accounts(),
      this.kind(),
      'destination',
      this.activeMemberId(),
      this.canRecordAny(),
    ),
  );

  protected readonly selectedSourceAccount = computed(
    () => this.sourceAccounts().find((a) => a.id === this.sourceAccountId()) ?? null,
  );

  protected readonly selectedDestinationAccount = computed(
    () => this.destinationAccounts().find((a) => a.id === this.destinationAccountId()) ?? null,
  );

  protected readonly amountCurrency = computed(
    () =>
      this.selectedSourceAccount()?.currency ??
      this.selectedDestinationAccount()?.currency ??
      'MDL',
  );

  protected readonly dualCurrencyActive = computed(() =>
    isCrossCurrencyTransfer(
      this.kind(),
      this.selectedSourceAccount(),
      this.selectedDestinationAccount(),
    ),
  );

  protected readonly matchingCategories = computed(() => {
    const targetKind = targetCategoryKindForTx(this.kind());
    return this.categories().filter((c) => c.kind === targetKind && c.deleted_at === null);
  });

  protected readonly sameAccountError = computed(() => {
    if (!this.showSource() || !this.showDestination()) {
      return false;
    }
    const src = this.sourceAccountId();
    const dst = this.destinationAccountId();
    return Boolean(src && dst && src === dst);
  });

  protected readonly accountsMissingError = computed(() => {
    if (this.showSource() && !this.selectedSourceAccount()) {
      return true;
    }
    return this.showDestination() && !this.selectedDestinationAccount();
  });

  protected readonly amountInvalid = computed(() => !isPositiveDecimalString(this.amount()));

  protected readonly destAmountInvalid = computed(
    () => this.dualCurrencyActive() && !isPositiveDecimalString(this.destinationAmount()),
  );

  protected readonly categoryMissingError = computed(
    () =>
      this.categoryRequired() &&
      !this.matchingCategories().some((c) => c.id === this.categoryId()),
  );

  protected readonly hasValidationErrors = computed(
    () =>
      this.accountsMissingError() ||
      this.sameAccountError() ||
      this.amountInvalid() ||
      this.destAmountInvalid() ||
      this.categoryMissingError(),
  );

  constructor() {
    effect(() => {
      const orig = this.original();
      const accs = this.accounts();
      const cats = this.categories();
      const defaultAcc = this.defaultAccountId();
      this.resetFromInputs(orig, accs, cats, defaultAcc);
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

  protected kindLabelKey(kind: string): TranslationKey {
    return `ledger.kind.${kind}` as TranslationKey;
  }

  protected selectKind(kind: CreatableTransactionKind): void {
    this.rotateKeyIfNeeded();
    this.kind.set(kind);
    this.errorMessage.set(null);
    this.syncLegAccountsForKind(kind);
    this.syncCategoryForKind(kind);
    if (!this.dualCurrencyActive()) {
      this.destinationAmount.set('');
    }
  }

  protected onFieldChange(targetSignal: { set(v: string): void }, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
      this.rotateKeyIfNeeded();
      targetSignal.set(target.value);
      if (!this.dualCurrencyActive()) {
        this.destinationAmount.set('');
      }
    }
  }

  protected categoryNameFor(categoryId: string | null): string | null {
    if (!categoryId) {
      return null;
    }
    return this.categories().find((c) => c.id === categoryId)?.name ?? null;
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    this.submitted.set(true);
    this.errorMessage.set(null);

    if (this.submitting() || this.hasValidationErrors()) {
      return;
    }

    this.submitting.set(true);
    const payload = this.buildPayload();
    try {
      const orig = this.original();
      if (orig) {
        const result = await firstValueFrom(this.api.amendTransaction(orig.id, payload));
        this.amended.emit(result);
      } else {
        const created = await firstValueFrom(this.api.recordTransaction(payload));
        this.recorded.emit(created);
      }
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && err.code === 'TRANSACTION_DELETED') {
        this.deletedStale.emit();
        return;
      }
      this.rotateKeyOnNextEdit = true;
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

  private rotateKeyIfNeeded(): void {
    if (!this.rotateKeyOnNextEdit) {
      return;
    }
    this.rotateKeyOnNextEdit = false;
    this.idempotencyKey.set(generateIdempotencyKey());
  }

  private resetFromInputs(
    orig: TransactionResponse | null,
    accounts: readonly AccountLookupItem[],
    categories: readonly CategoryResponse[],
    defaultAccountId: string | null,
  ): void {
    this.rotateKeyOnNextEdit = false;
    this.submitted.set(false);
    this.errorMessage.set(null);
    this.idempotencyKey.set(generateIdempotencyKey());

    if (orig) {
      const safeKind: CreatableTransactionKind = CREATABLE_KINDS.includes(
        orig.kind as CreatableTransactionKind,
      )
        ? (orig.kind as CreatableTransactionKind)
        : 'expense';
      this.kind.set(safeKind);
      this.sourceAccountId.set(orig.source_account_id ?? '');
      this.destinationAccountId.set(orig.destination_account_id ?? '');
      this.amount.set(orig.amount.amount);
      this.destinationAmount.set(orig.destination_amount?.amount ?? '');
      this.categoryId.set(orig.category_id ?? '');
      this.occurredAtLocal.set(toUtcDateTimeInputValue(orig.occurred_at));
      this.description.set(orig.description ?? '');
      this.tagsText.set(orig.tags.join(', '));
      return;
    }

    this.kind.set('expense');
    this.amount.set('');
    this.destinationAmount.set('');
    this.occurredAtLocal.set(toUtcDateTimeInputValue(new Date().toISOString()));
    this.description.set('');
    this.tagsText.set('');
    this.pickInitialAccounts('expense', accounts, defaultAccountId);
    this.pickInitialCategory('expense', categories);
  }

  private pickInitialAccounts(
    kind: CreatableTransactionKind,
    accounts: readonly AccountLookupItem[],
    defaultAccountId: string | null,
  ): void {
    const srcList = filterAccountsForTxLeg(
      accounts,
      kind,
      'source',
      this.activeMemberId(),
      this.canRecordAny(),
    );
    const dstList = filterAccountsForTxLeg(
      accounts,
      kind,
      'destination',
      this.activeMemberId(),
      this.canRecordAny(),
    );
    const preferredSrc = srcList.find((a) => a.id === defaultAccountId) ?? srcList[0];
    this.sourceAccountId.set(kind !== 'income' ? (preferredSrc?.id ?? '') : '');
    const preferredDst =
      dstList.find((a) => a.id !== preferredSrc?.id) ?? dstList[0];
    this.destinationAccountId.set(kind !== 'expense' ? (preferredDst?.id ?? '') : '');
  }

  private pickInitialCategory(
    kind: CreatableTransactionKind,
    categories: readonly CategoryResponse[],
  ): void {
    const targetKind = targetCategoryKindForTx(kind);
    const matches = categories.filter((c) => c.kind === targetKind && c.deleted_at === null);
    this.categoryId.set(kind === 'expense' || kind === 'income' ? (matches[0]?.id ?? '') : '');
  }

  private syncLegAccountsForKind(kind: CreatableTransactionKind): void {
    const srcList = this.sourceAccounts();
    const dstList = this.destinationAccounts();
    if (kind === 'income') {
      this.sourceAccountId.set('');
    } else if (!srcList.some((a) => a.id === this.sourceAccountId())) {
      this.sourceAccountId.set(srcList[0]?.id ?? '');
    }

    if (kind === 'expense') {
      this.destinationAccountId.set('');
    } else if (!dstList.some((a) => a.id === this.destinationAccountId())) {
      const nextDst = dstList.find((a) => a.id !== this.sourceAccountId()) ?? dstList[0];
      this.destinationAccountId.set(nextDst?.id ?? '');
    }
  }

  private syncCategoryForKind(kind: CreatableTransactionKind): void {
    const matches = this.matchingCategories();
    if (kind === 'expense' || kind === 'income') {
      if (!matches.some((c) => c.id === this.categoryId())) {
        this.categoryId.set(matches[0]?.id ?? '');
      }
      return;
    }
    if (!matches.some((c) => c.id === this.categoryId())) {
      this.categoryId.set('');
    }
  }

  private buildPayload(): CreateTransactionRequest {
    const k = this.kind();
    const dstAcc = this.selectedDestinationAccount();
    const desc = this.description().trim();
    const cat = this.categoryId().trim();

    return {
      kind: k,
      amount: {
        amount: this.amount().trim(),
        currency: this.amountCurrency(),
      },
      destination_amount:
        this.dualCurrencyActive() && dstAcc
          ? { amount: this.destinationAmount().trim(), currency: dstAcc.currency }
          : null,
      source_account_id: this.showSource() ? this.sourceAccountId() : null,
      destination_account_id: this.showDestination() ? this.destinationAccountId() : null,
      category_id: cat || null,
      tags: parseTagsInput(this.tagsText()),
      description: desc || null,
      occurred_at: fromDateTimeInputToUtcIso(this.occurredAtLocal()),
      idempotency_key: this.idempotencyKey(),
    };
  }
}
