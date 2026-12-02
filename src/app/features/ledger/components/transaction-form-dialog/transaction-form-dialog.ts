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
  untracked,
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
  StaleTransactionReason,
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
  staleReasonFor,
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
  readonly stale = output<StaleTransactionReason>();

  private readonly api = inject(LedgerApi);
  private readonly i18n = inject(I18nService);

  private rotateKeyOnNextEdit = false;
  /** Input value the amend form was initialised with; unchanged means "keep the original timestamp". */
  private initialOccurredAtLocal: string | null = null;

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

  protected readonly occurredAtInvalid = computed(
    () => fromDateTimeInputToUtcIso(this.occurredAtLocal()) === null,
  );

  protected readonly hasValidationErrors = computed(
    () =>
      this.accountsMissingError() ||
      this.sameAccountError() ||
      this.amountInvalid() ||
      this.destAmountInvalid() ||
      this.categoryMissingError() ||
      this.occurredAtInvalid(),
  );

  constructor() {
    // Re-initialise the form only when the edited transaction changes; lookup inputs are read untracked
    // so a late accounts/categories response never wipes what the user has typed.
    effect(() => {
      const orig = this.original();
      untracked(() => this.resetFromInputs(orig));
    });

    // Record mode: once lookups arrive, fill in still-empty account/category defaults without touching
    // any other field or the idempotency key.
    effect(() => {
      const accs = this.accounts();
      const cats = this.categories();
      const defaultAcc = this.defaultAccountId();
      if (untracked(() => this.original()) !== null) {
        return;
      }
      untracked(() => this.fillMissingDefaults(accs, cats, defaultAcc));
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

    const occurredAt = this.resolveOccurredAt();
    if (this.submitting() || this.hasValidationErrors() || occurredAt === null) {
      return;
    }

    this.submitting.set(true);
    const payload = this.buildPayload(occurredAt);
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
      const staleReason = staleReasonFor(err);
      if (staleReason) {
        this.stale.emit(staleReason);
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

  private resetFromInputs(orig: TransactionResponse | null): void {
    this.rotateKeyOnNextEdit = false;
    this.submitted.set(false);
    this.errorMessage.set(null);
    this.idempotencyKey.set(generateIdempotencyKey());
    if (orig) {
      this.applyOriginal(orig);
    } else {
      this.applyBlankRecord();
    }
  }

  private applyOriginal(orig: TransactionResponse): void {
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
    this.initialOccurredAtLocal = toUtcDateTimeInputValue(orig.occurred_at);
    this.occurredAtLocal.set(this.initialOccurredAtLocal);
    this.description.set(orig.description ?? '');
    this.tagsText.set(orig.tags.join(', '));
  }

  private applyBlankRecord(): void {
    this.initialOccurredAtLocal = null;
    this.kind.set('expense');
    this.amount.set('');
    this.destinationAmount.set('');
    this.occurredAtLocal.set(toUtcDateTimeInputValue(new Date().toISOString()));
    this.description.set('');
    this.tagsText.set('');
    this.sourceAccountId.set('');
    this.destinationAccountId.set('');
    this.categoryId.set('');
    this.fillMissingDefaults(this.accounts(), this.categories(), this.defaultAccountId());
  }

  private fillMissingDefaults(
    accounts: readonly AccountLookupItem[],
    categories: readonly CategoryResponse[],
    defaultAccountId: string | null,
  ): void {
    const kind = this.kind();
    if (!this.sourceAccountId() && !this.destinationAccountId()) {
      this.pickInitialAccounts(kind, accounts, defaultAccountId);
    }
    if (!this.categoryId()) {
      this.pickInitialCategory(kind, categories);
    }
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

  private buildPayload(occurredAt: string): CreateTransactionRequest {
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
      occurred_at: occurredAt,
      idempotency_key: this.idempotencyKey(),
    };
  }

  /**
   * Untouched amend date keeps the original timestamp verbatim (seconds and sub-seconds included);
   * otherwise the input is parsed, and `null` (empty/invalid) blocks submission.
   */
  private resolveOccurredAt(): string | null {
    const orig = this.original();
    const raw = this.occurredAtLocal();
    if (orig && raw === this.initialOccurredAtLocal) {
      return orig.occurred_at;
    }
    return fromDateTimeInputToUtcIso(raw);
  }
}
