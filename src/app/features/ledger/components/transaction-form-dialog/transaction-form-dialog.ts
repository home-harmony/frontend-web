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
import { disabled, form, FormField, maxLength, submit, validate } from '@angular/forms/signals';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmInput } from '@spartan-ng/helm/input';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { FieldError } from '../../../../shared/directives/field-error';
import { RadioGroup } from '../../../../shared/directives/radio-group';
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

interface TxFormModel {
  kind: CreatableTransactionKind;
  sourceAccountId: string;
  destinationAccountId: string;
  /** Monetary inputs stay decimal strings (rules §4). */
  amount: string;
  destinationAmount: string;
  categoryId: string;
  occurredAtLocal: string;
  description: string;
  tagsText: string;
}

const BLANK_MODEL: TxFormModel = {
  kind: 'expense',
  sourceAccountId: '',
  destinationAccountId: '',
  amount: '',
  destinationAmount: '',
  categoryId: '',
  occurredAtLocal: '',
  description: '',
  tagsText: '',
};

@Component({
  selector: 'app-transaction-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DialogShell,
    FieldError,
    FormField,
    HlmBadge,
    HlmButton,
    HlmInput,
    MoneyDisplay,
    RadioGroup,
    TranslatePipe,
  ],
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
  private readonly model = signal<TxFormModel>(BLANK_MODEL);
  /** Generated once per dialog open; rotated only on the first edit after a failed submit. */
  protected readonly idempotencyKey = signal(generateIdempotencyKey());
  /** Errors show after the first submit attempt, not on blur. */
  protected readonly submitted = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly kind = computed(() => this.model().kind);
  protected readonly isAmend = computed(() => this.original() !== null);
  protected readonly showSource = computed(() => this.kind() !== 'income');
  protected readonly showDestination = computed(() => this.kind() !== 'expense');
  protected readonly categoryRequired = computed(
    () => this.kind() === 'expense' || this.kind() === 'income',
  );

  protected readonly sourceAccounts = computed(() => this.legAccounts(this.accounts(), this.kind(), 'source'));
  protected readonly destinationAccounts = computed(() =>
    this.legAccounts(this.accounts(), this.kind(), 'destination'),
  );

  protected readonly selectedSourceAccount = computed(
    () => this.sourceAccounts().find((a) => a.id === this.model().sourceAccountId) ?? null,
  );
  protected readonly selectedDestinationAccount = computed(
    () =>
      this.destinationAccounts().find((a) => a.id === this.model().destinationAccountId) ?? null,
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
    const { sourceAccountId: src, destinationAccountId: dst } = this.model();
    return this.showSource() && this.showDestination() && Boolean(src && dst && src === dst);
  });

  /** The ids of the account selects still empty; the "accounts required" message names them. */
  protected readonly missingAccountIds = computed<readonly string[]>(() => [
    ...(this.showSource() && !this.selectedSourceAccount() ? ['tx-source-account'] : []),
    ...(this.showDestination() && !this.selectedDestinationAccount() ? ['tx-destination-account'] : []),
  ]);

  protected readonly accountsMissingError = computed(() => this.missingAccountIds().length > 0);

  protected readonly amountInvalid = computed(() => !isPositiveDecimalString(this.model().amount));
  protected readonly destAmountInvalid = computed(
    () => this.dualCurrencyActive() && !isPositiveDecimalString(this.model().destinationAmount),
  );
  protected readonly categoryMissingError = computed(
    () =>
      this.categoryRequired() &&
      !this.matchingCategories().some((c) => c.id === this.model().categoryId),
  );
  protected readonly occurredAtInvalid = computed(() => this.resolveOccurredAt() === null);

  protected readonly txForm = form(this.model, (p) => {
    disabled(p, () => this.txForm().submitting());
    maxLength(p.description, 240);
    validate(p, () =>
      this.accountsMissingError() ||
      this.sameAccountError() ||
      this.amountInvalid() ||
      this.destAmountInvalid() ||
      this.categoryMissingError() ||
      this.occurredAtInvalid()
        ? { kind: 'transaction' }
        : undefined,
    );
  });

  protected readonly submitting = computed(() => this.txForm().submitting());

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
      if (untracked(() => this.original()) === null) {
        const changes = untracked(() => this.missingDefaults(this.model(), accs, cats, defaultAcc));
        if (Object.keys(changes).length > 0) {
          untracked(() => this.patch(changes));
        }
      }
    });

    // Leaving FX mode drops the hidden destination amount, so it never reappears stale.
    let wasDual = false;
    effect(() => {
      const dual = this.dualCurrencyActive();
      if (wasDual && !dual) {
        untracked(() => this.patch({ destinationAmount: '' }));
      }
      wasDual = dual;
    });
  }

  protected kindLabelKey(kind: string): TranslationKey {
    return `ledger.kind.${kind}` as TranslationKey;
  }

  protected selectKind(kind: CreatableTransactionKind): void {
    this.rotateKeyIfNeeded();
    this.errorMessage.set(null);
    this.patch({ kind });
    this.syncLegAccountsForKind(kind);
    this.syncCategoryForKind(kind);
  }

  /** Any user edit after a failed submit starts a new attempt with a fresh idempotency key. */
  protected onEdited(): void {
    this.rotateKeyIfNeeded();
  }

  protected categoryNameFor(categoryId: string | null): string | null {
    return categoryId ? (this.categories().find((c) => c.id === categoryId)?.name ?? null) : null;
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.submitted.set(true);
    this.errorMessage.set(null);
    await submit(this.txForm, async () => {
      const payload = this.buildPayload(this.resolveOccurredAt() ?? '');
      try {
        const orig = this.original();
        if (orig) {
          this.amended.emit(await this.api.amendTransaction(orig.id, payload));
        } else {
          this.recorded.emit(await this.api.recordTransaction(payload));
        }
      } catch (err: unknown) {
        const staleReason = staleReasonFor(err);
        if (staleReason) {
          this.stale.emit(staleReason);
          return undefined;
        }
        this.rotateKeyOnNextEdit = true;
        this.errorMessage.set(
          err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
        );
      }
      return undefined;
    });
  }

  private patch(changes: Partial<TxFormModel>): void {
    this.model.update((m) => ({ ...m, ...changes }));
  }

  private legAccounts(
    accounts: readonly AccountLookupItem[],
    kind: CreatableTransactionKind,
    leg: 'source' | 'destination',
  ): readonly AccountLookupItem[] {
    return filterAccountsForTxLeg(accounts, kind, leg, this.activeMemberId(), this.canRecordAny());
  }

  private rotateKeyIfNeeded(): void {
    if (this.rotateKeyOnNextEdit) {
      this.rotateKeyOnNextEdit = false;
      this.idempotencyKey.set(generateIdempotencyKey());
    }
  }

  private resetFromInputs(orig: TransactionResponse | null): void {
    this.rotateKeyOnNextEdit = false;
    this.submitted.set(false);
    this.errorMessage.set(null);
    this.idempotencyKey.set(generateIdempotencyKey());
    this.initialOccurredAtLocal = orig ? toUtcDateTimeInputValue(orig.occurred_at) : null;
    if (orig) {
      this.model.set(this.modelFromOriginal(orig, this.initialOccurredAtLocal ?? ''));
      return;
    }
    const blank: TxFormModel = {
      ...BLANK_MODEL,
      occurredAtLocal: toUtcDateTimeInputValue(new Date().toISOString()),
    };
    const defaults = this.missingDefaults(
      blank,
      this.accounts(),
      this.categories(),
      this.defaultAccountId(),
    );
    this.model.set({ ...blank, ...defaults });
  }

  private modelFromOriginal(orig: TransactionResponse, occurredAtLocal: string): TxFormModel {
    const kind = CREATABLE_KINDS.includes(orig.kind as CreatableTransactionKind)
      ? (orig.kind as CreatableTransactionKind)
      : 'expense';
    return {
      kind,
      sourceAccountId: orig.source_account_id ?? '',
      destinationAccountId: orig.destination_account_id ?? '',
      amount: orig.amount.amount,
      destinationAmount: orig.destination_amount?.amount ?? '',
      categoryId: orig.category_id ?? '',
      occurredAtLocal,
      description: orig.description ?? '',
      tagsText: orig.tags.join(', '),
    };
  }

  /** Account and category defaults for the fields of `m` that are still empty. */
  private missingDefaults(
    m: TxFormModel,
    accounts: readonly AccountLookupItem[],
    categories: readonly CategoryResponse[],
    defaultAccountId: string | null,
  ): Partial<TxFormModel> {
    const changes: Partial<TxFormModel> = {};
    if (!m.sourceAccountId && !m.destinationAccountId) {
      const srcList = this.legAccounts(accounts, m.kind, 'source');
      const dstList = this.legAccounts(accounts, m.kind, 'destination');
      const preferredSrc = srcList.find((a) => a.id === defaultAccountId) ?? srcList[0];
      const preferredDst = dstList.find((a) => a.id !== preferredSrc?.id) ?? dstList[0];
      changes.sourceAccountId = m.kind !== 'income' ? (preferredSrc?.id ?? '') : '';
      changes.destinationAccountId = m.kind !== 'expense' ? (preferredDst?.id ?? '') : '';
    }
    if (!m.categoryId) {
      const targetKind = targetCategoryKindForTx(m.kind);
      const firstMatch = categories.find((c) => c.kind === targetKind && c.deleted_at === null);
      changes.categoryId =
        m.kind === 'expense' || m.kind === 'income' ? (firstMatch?.id ?? '') : '';
    }
    return changes;
  }

  private syncLegAccountsForKind(kind: CreatableTransactionKind): void {
    const srcList = this.sourceAccounts();
    const dstList = this.destinationAccounts();
    const { sourceAccountId, destinationAccountId } = this.model();
    let src = sourceAccountId;
    if (kind === 'income') {
      src = '';
    } else if (!srcList.some((a) => a.id === src)) {
      src = srcList[0]?.id ?? '';
    }
    let dst = destinationAccountId;
    if (kind === 'expense') {
      dst = '';
    } else if (!dstList.some((a) => a.id === dst)) {
      dst = (dstList.find((a) => a.id !== src) ?? dstList[0])?.id ?? '';
    }
    this.patch({ sourceAccountId: src, destinationAccountId: dst });
  }

  private syncCategoryForKind(kind: CreatableTransactionKind): void {
    const matches = this.matchingCategories();
    if (!matches.some((c) => c.id === this.model().categoryId)) {
      this.patch({
        categoryId: kind === 'expense' || kind === 'income' ? (matches[0]?.id ?? '') : '',
      });
    }
  }

  private buildPayload(occurredAt: string): CreateTransactionRequest {
    const m = this.model();
    const dstAcc = this.selectedDestinationAccount();
    return {
      kind: m.kind,
      amount: { amount: m.amount.trim(), currency: this.amountCurrency() },
      destination_amount:
        this.dualCurrencyActive() && dstAcc
          ? { amount: m.destinationAmount.trim(), currency: dstAcc.currency }
          : null,
      source_account_id: this.showSource() ? m.sourceAccountId : null,
      destination_account_id: this.showDestination() ? m.destinationAccountId : null,
      category_id: m.categoryId.trim() || null,
      tags: parseTagsInput(m.tagsText),
      description: m.description.trim() || null,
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
    const raw = this.model().occurredAtLocal;
    if (orig && raw === this.initialOccurredAtLocal) {
      return orig.occurred_at;
    }
    return fromDateTimeInputToUtcIso(raw);
  }
}
