import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  applyEach,
  form,
  FormField,
  type SchemaPathTree,
  submit,
  validate,
} from '@angular/forms/signals';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { knownWireValue } from '../../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { FieldError } from '../../../../shared/directives/field-error';
import {
  type CategoryLookupItem,
  parseListCategoryLookupResponse,
} from '../../../../shared/models/category-lookup';
import { CategoriesLookup } from '../../../../shared/services/categories-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { showFieldError } from '../../../../shared/utils/form-field';
import { ApproveBudgetDialog } from '../../components/approve-budget-dialog/approve-budget-dialog';
import {
  type BudgetEnvelopeResponse,
  type BudgetResponse,
  ENVELOPE_KINDS,
  type EnvelopeInput,
  type EnvelopeKind,
  parseBudgetResponse,
  type PutBudgetEnvelopesRequest,
} from '../../models/budget-dto';
import { BudgetApi } from '../../services/budget-api';
import {
  budgetMissingFxPairs,
  budgetStatusLabelKey,
  type BudgetYearMonth,
  currentUtcYearMonth,
  DEFAULT_ALERT_THRESHOLD,
  envelopeKindLabelKey,
  formatYearMonth,
  isOverBudget,
  isValidNonNegativeDecimal,
  parseAlertThreshold,
  shiftYearMonth,
  sortEnvelopes,
  spentPercentCapped,
} from '../../utils/budget-policy';

interface DraftEnvelopeRow {
  readonly kind: EnvelopeKind;
  readonly categoryId: string;
  readonly limitAmount: string;
  readonly alertThresholdPercent: string;
}

interface DraftFormModel {
  readonly incomeExpected: string;
  readonly envelopes: readonly DraftEnvelopeRow[];
}

/** `/workspace/budget`, mock M17: monthly budget envelopes, spent bars, draft edit, and Owner approval. */
@Component({
  selector: 'app-monthly-budget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ApproveBudgetDialog,
    FamilyDeletedCard,
    FieldError,
    FormField,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmInput,
    HlmTableImports,
    MoneyDisplay,
    TranslatePipe,
  ],
  templateUrl: './monthly-budget.html',
  styleUrl: './monthly-budget.css',
})
export class MonthlyBudget {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(BudgetApi);
  private readonly categoriesLookup = inject(CategoriesLookup);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly eviction = new FamilyEviction();
  protected readonly selectedMonth = signal<BudgetYearMonth>(currentUtcYearMonth());
  protected readonly editingDraft = signal(false);
  protected readonly approveDialogOpen = signal(false);
  protected readonly creatingDraft = signal(false);
  protected readonly envelopeKinds = ENVELOPE_KINDS;
  private readonly mutationError = signal<string | null>(null);

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canViewBudget() && !this.eviction.code()
      ? familyId
      : undefined;
  });

  private readonly budgetResource = httpResource(
    () => {
      if (!this.loadKey()) {
        return undefined;
      }
      const ym = this.selectedMonth();
      return this.api.getRequest(ym.year, ym.month);
    },
    { parse: parseBudgetResponse },
  );

  private readonly categoriesResource = httpResource(
    () =>
      this.loadKey() && this.workspaceStore.canAccessLedger()
        ? this.categoriesLookup.listRequest({ includeDeleted: true })
        : undefined,
    { parse: parseListCategoryLookupResponse },
  );

  private readonly draftModel = signal<DraftFormModel>(this.emptyDraftModel());
  protected readonly draftForm = form(this.draftModel, (p) => {
    validate(p.incomeExpected, ({ value }) =>
      isValidNonNegativeDecimal(value()) ? undefined : { kind: 'amount' },
    );
    applyEach(p.envelopes, (row) => this.applyEnvelopeRowRules(row, p));
  });

  protected readonly savingDraft = computed(() => this.draftForm().submitting());
  protected readonly canManage = this.workspaceStore.canManageBudget;
  protected readonly loading = this.budgetResource.isLoading;

  protected readonly notFound = computed(() => {
    const err = this.budgetResource.error();
    return err instanceof ApiHttpError && err.code === 'BUDGET_NOT_FOUND';
  });

  private readonly loadError = computed(() => {
    const err = this.budgetResource.error();
    return err instanceof ApiHttpError && err.code === 'BUDGET_NOT_FOUND' ? null : err;
  });
  private readonly loadErrorMessage = this.eviction.errorMessage(this.loadError);
  protected readonly errorMessage = computed(
    () => this.mutationError() ?? this.loadErrorMessage(),
  );

  protected readonly budget = computed(() =>
    this.budgetResource.hasValue() && !this.budgetResource.error()
      ? this.budgetResource.value()
      : null,
  );

  protected readonly yearMonthLabel = computed(() => formatYearMonth(this.selectedMonth()));
  protected readonly homeCurrency = computed(
    () =>
      this.budget()?.total_income_expected.currency ??
      this.workspaceStore.activeWorkspace()?.family.home_currency ??
      'MDL',
  );

  private readonly categories = computed<readonly CategoryLookupItem[]>(() =>
    this.categoriesResource.hasValue() ? this.categoriesResource.value().items : [],
  );
  private readonly categoryById = computed(
    () => new Map(this.categories().map((category) => [category.id, category])),
  );

  protected readonly editableCategories = computed(() => {
    const selectedIds = new Set(this.draftModel().envelopes.map((row) => row.categoryId));
    return this.categories().filter(
      (cat) => cat.kind === 'expense' && (cat.deleted_at === null || selectedIds.has(cat.id)),
    );
  });

  protected readonly sortedEnvelopes = computed(() => {
    const current = this.budget();
    return current ? sortEnvelopes(current.envelopes) : [];
  });
  protected readonly committedEnvelopes = computed(() =>
    this.sortedEnvelopes().filter((env) => env.kind === 'committed'),
  );
  protected readonly discretionaryEnvelopes = computed(() =>
    this.sortedEnvelopes().filter((env) => env.kind === 'discretionary'),
  );
  protected readonly otherEnvelopes = computed(() =>
    this.sortedEnvelopes().filter((env) => knownWireValue(ENVELOPE_KINDS, env.kind) === null),
  );
  protected readonly missingFxPairs = computed(() => {
    const current = this.budget();
    return current ? budgetMissingFxPairs(current) : [];
  });

  protected readonly isDraft = computed(() => this.budget()?.status === 'draft');
  protected readonly isActiveBudget = computed(() => this.budget()?.status === 'active');
  protected readonly canEditDraft = computed(
    () => this.canManage() && this.isDraft() && this.otherEnvelopes().length === 0,
  );
  protected readonly statusLabelKey = budgetStatusLabelKey;
  protected readonly unknownKindLabelKey = (kind: BudgetEnvelopeResponse['kind']) =>
    envelopeKindLabelKey(kind);
  protected readonly percentCapped = spentPercentCapped;
  protected readonly overBudget = isOverBudget;

  constructor() {
    this.eviction.watch(this.loadError);
    effect(() => {
      const lookupErr = this.categoriesResource.error();
      untracked(() => this.eviction.handle(lookupErr));
    });
    effect(() => {
      this.loadKey();
      this.selectedMonth();
      untracked(() => this.resetViewState());
    });
  }

  protected shiftMonth(delta: number): void {
    this.selectedMonth.update((ym) => shiftYearMonth(ym, delta));
  }

  protected jumpToCurrentMonth(): void {
    this.selectedMonth.set(currentUtcYearMonth());
  }

  protected categoryName(categoryId: string): string {
    return this.categoryById().get(categoryId)?.name ?? '—';
  }

  protected kindLabelKey(kind: EnvelopeKind): TranslationKey {
    return `budget.kind.${kind}` as const;
  }

  protected categoryErrorKey(errors: readonly { readonly kind: string }[]): TranslationKey {
    return errors.some((e) => e.kind === 'duplicate')
      ? 'budget.duplicateCategory'
      : 'budget.categoryRequired';
  }

  protected enterEditMode(): void {
    const current = this.budget();
    if (!current || !this.canEditDraft()) {
      return;
    }
    this.mutationError.set(null);
    this.draftForm().reset(this.draftModelFromBudget(current));
    this.editingDraft.set(true);
  }

  protected cancelEditMode(): void {
    this.editingDraft.set(false);
    this.mutationError.set(null);
  }

  protected addEnvelopeRow(): void {
    const nextRow: DraftEnvelopeRow = {
      kind: 'discretionary',
      categoryId: '',
      limitAmount: '0.00',
      alertThresholdPercent: String(DEFAULT_ALERT_THRESHOLD),
    };
    this.draftModel.update((prev) => ({
      ...prev,
      envelopes: [...prev.envelopes, nextRow],
    }));
  }

  protected removeEnvelopeRow(index: number): void {
    this.draftModel.update((prev) => ({
      ...prev,
      envelopes: prev.envelopes.filter((_, i) => i !== index),
    }));
  }

  protected async createDraft(): Promise<void> {
    const familyId = this.loadKey();
    const ym = this.selectedMonth();
    if (!familyId || !this.canManage() || this.creatingDraft()) {
      return;
    }
    this.creatingDraft.set(true);
    this.mutationError.set(null);
    try {
      const created = await this.api.createDraft(ym.year, ym.month);
      if (this.loadKey() === familyId && formatYearMonth(this.selectedMonth()) === created.year_month) {
        this.budgetResource.set(created);
      }
    } catch (err: unknown) {
      this.handleMutationError(err, familyId);
    } finally {
      this.creatingDraft.set(false);
    }
  }

  protected async saveDraft(event: Event): Promise<void> {
    event.preventDefault();
    const familyId = this.loadKey();
    const ym = this.selectedMonth();
    if (!familyId || !this.canManage()) {
      return;
    }
    this.mutationError.set(null);
    await submit(this.draftForm, () => this.persistDraft(familyId, ym));
  }

  protected onApproved(updated: BudgetResponse): void {
    this.approveDialogOpen.set(false);
    this.editingDraft.set(false);
    this.budgetResource.set(updated);
  }

  private async persistDraft(familyId: string, ym: BudgetYearMonth): Promise<undefined> {
    try {
      const updated = await this.api.replaceEnvelopes(ym.year, ym.month, this.buildPutPayload());
      if (this.loadKey() === familyId) {
        this.budgetResource.set(updated);
        this.editingDraft.set(false);
      }
    } catch (err: unknown) {
      this.handleMutationError(err, familyId);
    }
    return undefined;
  }

  private handleMutationError(err: unknown, familyId: string): void {
    if (!this.eviction.handle(err, familyId) && this.loadKey() === familyId) {
      this.mutationError.set(this.eviction.localize(err));
    }
  }

  private applyEnvelopeRowRules(
    row: SchemaPathTree<DraftEnvelopeRow>,
    root: SchemaPathTree<DraftFormModel>,
  ): void {
    validate(row.categoryId, ({ value, valueOf }) => {
      const id = value().trim();
      if (!id) {
        return { kind: 'required' };
      }
      const rows = valueOf(root.envelopes);
      return rows.filter((entry) => entry.categoryId === id).length > 1
        ? { kind: 'duplicate' }
        : undefined;
    });
    validate(row.limitAmount, ({ value }) =>
      isValidNonNegativeDecimal(value()) ? undefined : { kind: 'amount' },
    );
    validate(row.alertThresholdPercent, ({ value }) =>
      parseAlertThreshold(value()) !== null ? undefined : { kind: 'threshold' },
    );
  }

  private buildPutPayload(): PutBudgetEnvelopesRequest {
    const currency = this.homeCurrency();
    const raw = this.draftModel();
    const envelopes: EnvelopeInput[] = raw.envelopes.map((row, index) => ({
      kind: row.kind,
      category_id: row.categoryId,
      limit_amount: { amount: row.limitAmount.trim(), currency },
      order_index: index + 1,
      alert_threshold_percent: parseAlertThreshold(row.alertThresholdPercent),
    }));
    return {
      total_income_expected: { amount: raw.incomeExpected.trim(), currency },
      envelopes,
    };
  }

  private resetViewState(): void {
    this.editingDraft.set(false);
    this.approveDialogOpen.set(false);
    this.mutationError.set(null);
    this.draftForm().reset(this.emptyDraftModel());
  }

  private emptyDraftModel(): DraftFormModel {
    return { incomeExpected: '0.00', envelopes: [] };
  }

  private draftModelFromBudget(budget: BudgetResponse): DraftFormModel {
    return {
      incomeExpected: budget.total_income_expected.amount,
      envelopes: sortEnvelopes(budget.envelopes).map((env) => ({
        kind: knownWireValue(ENVELOPE_KINDS, env.kind) ?? 'discretionary',
        categoryId: env.category_id,
        limitAmount: env.limit_amount.amount,
        alertThresholdPercent: String(env.alert_threshold_percent),
      })),
    };
  }
}
