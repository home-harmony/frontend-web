import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { knownWireValue } from '../../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CursorPagination } from '../../../../shared/components/cursor-pagination/cursor-pagination';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import {
  type AccountLookupItem,
  parseListAccountLookupResponse,
} from '../../../../shared/models/account-lookup';
import {
  type CategoryLookupItem,
  parseListCategoryLookupResponse,
} from '../../../../shared/models/category-lookup';
import {
  type LoanLookupItem,
  parseListLoanLookupResponse,
} from '../../../../shared/models/loan-lookup';
import { AccountsLookup } from '../../../../shared/services/accounts-lookup';
import { CategoriesLookup } from '../../../../shared/services/categories-lookup';
import { LoansLookup } from '../../../../shared/services/loans-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { DeleteRecurringDialog } from '../../components/delete-recurring-dialog/delete-recurring-dialog';
import { RecordRecurringDialog } from '../../components/record-recurring-dialog/record-recurring-dialog';
import { RecurringFormDialog } from '../../components/recurring-form-dialog/recurring-form-dialog';
import {
  PAYMENT_FREQUENCIES,
  parseListRecurringPaymentsResponse,
  parseRecurringPaymentRecordPage,
  type RecurringPaymentRecordPage,
  type RecurringPaymentRecordResponse,
  type RecurringPaymentResponse,
} from '../../models/recurring-dto';
import { RecurringApi } from '../../services/recurring-api';
import {
  canRecordOnAccount,
  canReverseOnAccount,
  hasKnownRecurringEnums,
  recordBadgeFor,
  recurringKindLabelKey,
  type RecurringRecordBadge,
} from '../../utils/recurring-policy';

/** `/workspace/recurring`, mock M14: recurring payments registry, KPIs, and payment history. */
@Component({
  selector: 'app-recurring-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CursorPagination,
    DeleteRecurringDialog,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmTableImports,
    MoneyDisplay,
    RecordRecurringDialog,
    RecurringFormDialog,
    TranslatePipe,
  ],
  templateUrl: './recurring-list.html',
  styleUrl: './recurring-list.css',
})
export class RecurringList {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(RecurringApi);
  private readonly accountsLookup = inject(AccountsLookup);
  private readonly categoriesLookup = inject(CategoriesLookup);
  private readonly loansLookup = inject(LoansLookup);
  private readonly i18n = inject(I18nService);

  protected readonly eviction = new FamilyEviction();
  protected readonly includeInactive = signal(false);

  protected readonly formDialogOpen = signal(false);
  protected readonly editingItem = signal<RecurringPaymentResponse | null>(null);
  protected readonly recordingItem = signal<RecurringPaymentResponse | null>(null);
  protected readonly deletingItem = signal<RecurringPaymentResponse | null>(null);
  protected readonly selectedHistoryId = signal<string | null>(null);

  private readonly actionError = signal<string | null>(null);
  protected readonly reversingRecordId = signal<string | null>(null);
  private recordStale = false;

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canViewRecurring() && !this.eviction.code()
      ? familyId
      : undefined;
  });

  private readonly recurringResource = httpResource(
    () =>
      this.loadKey()
        ? this.api.listRequest({ includeInactive: this.includeInactive() })
        : undefined,
    { parse: parseListRecurringPaymentsResponse },
  );

  private readonly accountsResource = httpResource(
    () =>
      this.loadKey() && this.workspaceStore.canAccessAccounts()
        ? this.accountsLookup.listRequest(true)
        : undefined,
    { parse: parseListAccountLookupResponse },
  );

  private readonly categoriesResource = httpResource(
    () =>
      this.loadKey() && this.workspaceStore.canAccessLedger()
        ? this.categoriesLookup.listRequest({ includeDeleted: true })
        : undefined,
    { parse: parseListCategoryLookupResponse },
  );

  private readonly loansResource = httpResource(
    () =>
      this.loadKey() &&
      this.workspaceStore.canManageRecurring() &&
      this.workspaceStore.canViewLoans()
        ? this.loansLookup.listRequest(false)
        : undefined,
    { parse: parseListLoanLookupResponse },
  );

  private readonly firstRecordsPageResource = httpResource(
    () => {
      const id = this.selectedHistoryId();
      return this.loadKey() && id ? this.api.recordsRequest(id) : undefined;
    },
    { parse: parseRecurringPaymentRecordPage },
  );

  private readonly recordsPages = linkedSignal<
    RecurringPaymentRecordPage | undefined,
    RecurringPaymentRecordPage
  >({
    source: () =>
      this.firstRecordsPageResource.hasValue() ? this.firstRecordsPageResource.value() : undefined,
    computation: (page) => page ?? { items: [], next_cursor: null, has_more: false },
  });

  protected readonly loadingMoreRecords = linkedSignal(() => {
    this.selectedHistoryId();
    this.loadKey();
    return false;
  });

  protected readonly items = computed<readonly RecurringPaymentResponse[]>(() =>
    this.recurringResource.hasValue() ? this.recurringResource.value().items : [],
  );
  protected readonly loading = this.recurringResource.isLoading;

  protected readonly accounts = computed<readonly AccountLookupItem[]>(() =>
    this.accountsResource.hasValue() ? this.accountsResource.value().items : [],
  );
  protected readonly categories = computed<readonly CategoryLookupItem[]>(() =>
    this.categoriesResource.hasValue() ? this.categoriesResource.value().items : [],
  );
  protected readonly loans = computed<readonly LoanLookupItem[]>(() =>
    this.loansResource.hasValue() ? this.loansResource.value().items : [],
  );

  private readonly accountById = computed(
    () => new Map(this.accounts().map((account) => [account.id, account])),
  );
  private readonly categoryById = computed(
    () => new Map(this.categories().map((category) => [category.id, category])),
  );
  private readonly loanById = computed(() => new Map(this.loans().map((loan) => [loan.id, loan])));

  protected readonly canManage = this.workspaceStore.canManageRecurring;
  protected readonly homeCurrency = computed(
    () => this.workspaceStore.activeWorkspace()?.family.home_currency ?? 'MDL',
  );

  protected readonly activeCount = computed(
    () => this.items().filter((item) => item.is_active).length,
  );
  protected readonly linkedInsuranceCount = computed(
    () =>
      this.items().filter(
        (item) => item.is_active && item.kind === 'insurance' && item.linked_loan_id !== null,
      ).length,
  );
  protected readonly nextUpcomingItem = computed(
    () => this.items().find((item) => item.is_active && item.next_due_date !== null) ?? null,
  );

  protected readonly historyItem = computed(
    () => this.items().find((item) => item.id === this.selectedHistoryId()) ?? null,
  );
  protected readonly records = computed(() => this.recordsPages().items);
  protected readonly hasMoreRecords = computed(() => this.recordsPages().has_more);
  protected readonly loadingHistory = this.firstRecordsPageResource.isLoading;

  protected readonly reversibleRecordId = computed(() => {
    if (!this.canManage()) {
      return null;
    }
    const latest = this.records().find((record) => record.reversed_at === null);
    if (!latest) {
      return null;
    }
    const allowed = canReverseOnAccount(
      this.accountById().get(latest.payment_account_id),
      this.workspaceStore.activeMemberId(),
      this.workspaceStore.canRecordAnyTransaction(),
      this.workspaceStore.canRecordOwnTransactions(),
    );
    return allowed ? latest.id : null;
  });

  private readonly loadError = computed(
    () => this.recurringResource.error() ?? this.firstRecordsPageResource.error(),
  );
  private readonly loadErrorMessage = this.eviction.errorMessage(this.loadError);
  protected readonly errorMessage = computed(() => this.actionError() ?? this.loadErrorMessage());

  protected readonly kindLabelKey = recurringKindLabelKey;
  protected readonly canEditItem = hasKnownRecurringEnums;

  constructor() {
    this.eviction.watch(this.loadError);
    effect(() => {
      const lookupErr =
        this.accountsResource.error() ??
        this.categoriesResource.error() ??
        this.loansResource.error();
      untracked(() => this.eviction.handle(lookupErr));
    });
    effect(() => {
      this.loadKey();
      untracked(() => this.resetDialogs());
    });
  }

  protected toggleIncludeInactive(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.includeInactive.set(checked);
  }

  protected scheduleText(item: RecurringPaymentResponse): string {
    const known = knownWireValue(PAYMENT_FREQUENCIES, item.frequency);
    if (known === null) {
      return this.i18n.t('common.unknownValue');
    }
    if (known === 'irregular' || !item.frequency_config) {
      return `${this.i18n.t('recurring.frequency.irregular')} · ${this.i18n.t('recurring.noSchedule')}`;
    }
    const dayText =
      item.frequency_config.due_day === 'last'
        ? this.i18n.t('recurring.lastDayOfMonth')
        : this.i18n.t('recurring.dayOfMonth', { day: item.frequency_config.due_day });
    if (known === 'monthly') {
      return `${this.i18n.t('recurring.frequency.monthly')} · ${dayText}`;
    }
    const monthNum = item.frequency_config.anchor_month ?? 1;
    const monthText = this.i18n.t(`recurring.month.${monthNum}` as TranslationKey);
    const key = known === 'quarterly' ? 'recurring.everyQuarter' : 'recurring.everyYear';
    return this.i18n.t(key, { day: dayText, month: monthText });
  }

  protected accountLabel(accountId: string): string {
    const account = this.accountById().get(accountId);
    if (!account) {
      return '—';
    }
    return account.last_four ? `${account.name} ·${account.last_four}` : account.name;
  }

  protected categoryLabel(categoryId: string): string {
    return this.categoryById().get(categoryId)?.name ?? '—';
  }

  protected linkedLoanLabel(loanId: string | null): string | null {
    if (!loanId) {
      return null;
    }
    return this.loanById().get(loanId)?.name ?? loanId.slice(0, 8);
  }

  protected canRecordItem(item: RecurringPaymentResponse): boolean {
    if (!this.canManage() || !item.is_active) {
      return false;
    }
    return canRecordOnAccount(
      this.accountById().get(item.payment_account_id),
      this.workspaceStore.activeMemberId(),
      this.workspaceStore.canRecordAnyTransaction(),
      this.workspaceStore.canRecordOwnTransactions(),
    );
  }

  protected badgeFor(record: RecurringPaymentRecordResponse): RecurringRecordBadge {
    return recordBadgeFor(record);
  }

  protected badgeLabelKey(badge: RecurringRecordBadge): TranslationKey {
    return badge === 'unknown' ? 'common.unknownValue' : (`recurring.ledger.${badge}` as const);
  }

  protected openCreateDialog(): void {
    this.editingItem.set(null);
    this.formDialogOpen.set(true);
  }

  protected openEditDialog(item: RecurringPaymentResponse): void {
    this.editingItem.set(item);
    this.formDialogOpen.set(true);
  }

  protected toggleHistory(item: RecurringPaymentResponse): void {
    this.actionError.set(null);
    this.selectedHistoryId.update((current) => (current === item.id ? null : item.id));
  }

  protected onItemSaved(): void {
    this.formDialogOpen.set(false);
    this.editingItem.set(null);
    this.recurringResource.reload();
  }

  protected onItemDeleted(id: string): void {
    this.deletingItem.set(null);
    if (this.selectedHistoryId() === id) {
      this.selectedHistoryId.set(null);
    }
    this.recurringResource.reload();
  }

  protected onPaymentRecorded(): void {
    this.recordingItem.set(null);
    this.recurringResource.reload();
    if (this.selectedHistoryId()) {
      this.firstRecordsPageResource.reload();
    }
  }

  protected onRecordStale(): void {
    this.recordStale = true;
  }

  protected closeRecordDialog(): void {
    this.recordingItem.set(null);
    if (this.recordStale) {
      this.recordStale = false;
      this.recurringResource.reload();
      this.accountsResource.reload();
      this.categoriesResource.reload();
    }
  }

  protected async loadMoreRecords(): Promise<void> {
    const itemId = this.selectedHistoryId();
    const cursor = this.recordsPages().next_cursor;
    const familyId = this.loadKey();
    if (!itemId || !cursor || !familyId || this.loadingMoreRecords()) {
      return;
    }
    this.loadingMoreRecords.set(true);
    try {
      const page = await this.api.listRecordsPage(itemId, cursor);
      if (this.loadKey() === familyId && this.selectedHistoryId() === itemId) {
        this.recordsPages.update((prev) => ({ ...page, items: [...prev.items, ...page.items] }));
      }
    } catch (err: unknown) {
      if (!this.eviction.handle(err, familyId) && this.loadKey() === familyId) {
        this.actionError.set(this.eviction.localize(err));
      }
    } finally {
      if (this.loadKey() === familyId) {
        this.loadingMoreRecords.set(false);
      }
    }
  }

  protected async reverseRecord(
    item: RecurringPaymentResponse,
    record: RecurringPaymentRecordResponse,
  ): Promise<void> {
    const familyId = this.loadKey();
    if (!familyId || this.reversingRecordId()) {
      return;
    }
    this.reversingRecordId.set(record.id);
    this.actionError.set(null);
    try {
      await this.api.reverseRecord(item.id, record.id);
      if (this.loadKey() === familyId) {
        this.recurringResource.reload();
        this.firstRecordsPageResource.reload();
      }
    } catch (err: unknown) {
      if (!this.eviction.handle(err, familyId) && this.loadKey() === familyId) {
        this.actionError.set(this.eviction.localize(err));
      }
    } finally {
      if (this.loadKey() === familyId) {
        this.reversingRecordId.set(null);
      }
    }
  }

  private resetDialogs(): void {
    this.formDialogOpen.set(false);
    this.editingItem.set(null);
    this.recordingItem.set(null);
    this.deletingItem.set(null);
    this.selectedHistoryId.set(null);
    this.actionError.set(null);
    this.reversingRecordId.set(null);
    this.recordStale = false;
  }
}
