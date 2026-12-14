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
  type WritableSignal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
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
import type { CursorPageResponse, TransactionKind } from '../../../../shared/models/financial';
import { AccountsLookup } from '../../../../shared/services/accounts-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { CategoriesDialog } from '../../components/categories-dialog/categories-dialog';
import {
  DeleteTransactionDialog,
  type DeleteTransactionOutcome,
} from '../../components/delete-transaction-dialog/delete-transaction-dialog';
import { TransactionFormDialog } from '../../components/transaction-form-dialog/transaction-form-dialog';
import type {
  CategoryResponse,
  ListCategoriesResponse,
  ListTransactionsParams,
  StaleTransactionReason,
  TransactionListItem,
  TransactionResponse,
} from '../../models/ledger-dto';
import { LedgerApi } from '../../services/ledger-api';
import { toUtcEndOfDay, toUtcStartOfDay } from '../../utils/ledger-policy';

const PAGE_LIMIT = 25;

type TransactionPage = CursorPageResponse<TransactionListItem>;

const FILTER_KINDS: readonly TransactionKind[] = [
  'expense',
  'income',
  'transfer',
  'cash_withdrawal',
  'loan_payment',
  'reversal',
] as const;

@Component({
  selector: 'app-transactions-feed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CategoriesDialog,
    CursorPagination,
    DeleteTransactionDialog,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmInput,
    HlmTableImports,
    MoneyDisplay,
    RouterLink,
    TransactionFormDialog,
    TranslatePipe,
  ],
  templateUrl: './transactions-feed.html',
  styleUrl: './transactions-feed.css',
})
export class TransactionsFeed {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(LedgerApi);
  private readonly accountsLookup = inject(AccountsLookup);
  private readonly i18n = inject(I18nService);

  private readonly queryParamMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filterKinds = FILTER_KINDS;

  /** Holds requests back while the 410 recovery card is shown. */
  protected readonly eviction = new FamilyEviction();

  /** `familyId:switchVersion` while the ledger may load, otherwise `undefined`. */
  private readonly feedKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    const switchVer = this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canAccessLedger() && !this.eviction.code()
      ? `${familyId}:${switchVer}`
      : undefined;
  });

  // Filters reset on a switch between two loaded workspaces, but survive the first load (so a
  // deep-linked `?accountId=` applies) and a recovery from the 410 card.
  protected readonly kindFilter = this.filterSignal<TransactionKind | ''>('');
  protected readonly accountFilter = this.filterSignal(
    '',
    this.route.snapshot.queryParamMap.get('accountId') ?? '',
  );
  protected readonly categoryFilter = this.filterSignal('');
  protected readonly fromDate = this.filterSignal('');
  protected readonly toDate = this.filterSignal('');
  protected readonly includeAudit = this.filterSignal(false);

  private readonly listParams = computed(
    (): ListTransactionsParams => ({
      limit: PAGE_LIMIT,
      kind: this.kindFilter() || null,
      account: this.accountFilter() || null,
      category: this.categoryFilter() || null,
      from: toUtcStartOfDay(this.fromDate()),
      to: toUtcEndOfDay(this.toDate()),
      include_audit: this.includeAudit(),
    }),
  );

  private readonly feedResource = httpResource<TransactionPage>(() =>
    this.feedKey() ? this.api.transactionsRequest(this.listParams()) : undefined,
  );
  // Optional lookups: soft-deleted accounts are included so history rows keep their names.
  private readonly accountsResource = httpResource(
    () =>
      this.feedKey() && this.workspaceStore.canAccessAccounts()
        ? this.accountsLookup.listRequest(true)
        : undefined,
    { parse: parseListAccountLookupResponse },
  );
  private readonly categoriesResource = httpResource<ListCategoriesResponse>(() =>
    this.feedKey() ? this.api.categoriesRequest() : undefined,
  );

  private readonly firstPage = computed(() =>
    this.feedResource.hasValue() ? this.feedResource.value() : undefined,
  );
  /** First page plus the pages appended by "Load more"; resets with the first page. */
  private readonly pages = linkedSignal<TransactionPage | undefined, TransactionPage>({
    source: this.firstPage,
    computation: (page) => page ?? { items: [], next_cursor: null, has_more: false },
  });
  protected readonly loadingMore = linkedSignal(() => {
    this.firstPage();
    return false;
  });
  private readonly loadMoreError = linkedSignal<string | null>(() => {
    this.firstPage();
    return null;
  });

  protected readonly transactions = computed(() => this.pages().items);
  protected readonly hasMore = computed(() => this.pages().has_more);
  protected readonly loading = this.feedResource.isLoading;
  private readonly loadError = this.eviction.errorMessage(this.feedResource.error);
  protected readonly errorMessage = computed(() => this.loadMoreError() ?? this.loadError());
  protected readonly staleNotice = linkedSignal<StaleTransactionReason | null>(() => {
    this.feedKey();
    return null;
  });

  protected readonly accounts = computed<readonly AccountLookupItem[]>(() =>
    this.accountsResource.hasValue() ? this.accountsResource.value().items : [],
  );
  protected readonly categories = computed<readonly CategoryResponse[]>(() =>
    this.categoriesResource.hasValue() ? this.categoriesResource.value().items : [],
  );

  protected readonly categoriesDialogOpen = signal(false);
  protected readonly formDialogOpen = signal(false);
  protected readonly amendingTx = signal<TransactionResponse | null>(null);
  protected readonly deletingTx = signal<TransactionResponse | null>(null);

  protected readonly canRecord = computed(
    () =>
      this.workspaceStore.canRecordOwnTransactions() ||
      this.workspaceStore.canRecordAnyTransaction(),
  );
  protected readonly canRecordAny = computed(() => this.workspaceStore.canRecordAnyTransaction());
  protected readonly showScopedNotice = computed(
    () =>
      this.workspaceStore.canAccessLedger() && !this.workspaceStore.canViewAllTransactions(),
  );

  /**
   * The lookup includes soft-deleted accounts so history rows keep their names. The filter dropdown
   * offers active accounts, plus a deleted one only while it is the applied filter (e.g. deep-linked
   * via `?accountId=`).
   */
  protected readonly accountFilterOptions = computed(() => {
    const selectedId = this.accountFilter();
    return this.accounts().filter((acc) => acc.deleted_at === null || acc.id === selectedId);
  });

  protected readonly accountById = computed(
    () => new Map(this.accounts().map((acc) => [acc.id, acc] as const)),
  );

  protected readonly categoryMap = computed(() => {
    const map = new Map<string, CategoryResponse>();
    for (const cat of this.categories()) {
      map.set(cat.id, cat);
    }
    return map;
  });

  constructor() {
    this.eviction.watch(this.feedResource.error);
    effect(() => {
      const routeAccountId = this.queryParamMap().get('accountId') ?? '';
      if (routeAccountId) {
        untracked(() => this.accountFilter.set(routeAccountId));
      }
    });
    // A workspace switch invalidates any open dialog.
    effect(() => {
      this.feedKey();
      untracked(() => this.closeDialogs());
    });
  }

  protected kindLabelKey(kind: TransactionKind): TranslationKey {
    return `ledger.kind.${kind}` as const;
  }

  protected accountLabel(accountId: string | null): string {
    if (!accountId) {
      return '';
    }
    const acc = this.accountById().get(accountId);
    if (!acc) {
      return accountId.slice(0, 8);
    }
    return acc.deleted_at === null
      ? acc.name
      : `${acc.name} ${this.i18n.t('ledger.accountDeletedSuffix')}`;
  }

  protected categoryFor(categoryId: string | null): CategoryResponse | null {
    return categoryId ? (this.categoryMap().get(categoryId) ?? null) : null;
  }

  protected amountToneFor(tx: TransactionResponse): 'neutral' | 'signed' {
    return tx.kind === 'income' || tx.kind === 'expense' ? 'signed' : 'neutral';
  }

  protected formattedAmountFor(tx: TransactionResponse): string {
    if (tx.kind === 'expense') {
      return `-${tx.amount.amount}`;
    }
    return tx.amount.amount;
  }

  protected onSelectFilter(target: { set(v: string): void }, event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement || el instanceof HTMLInputElement) {
      target.set(el.value);
    }
  }

  protected onKindFilterChange(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement) {
      this.kindFilter.set((el.value as TransactionKind | '') ?? '');
    }
  }

  protected onAuditToggle(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) {
      this.includeAudit.set(el.checked);
    }
  }

  protected resetFilters(): void {
    this.kindFilter.set('');
    this.accountFilter.set('');
    this.categoryFilter.set('');
    this.fromDate.set('');
    this.toDate.set('');
    this.includeAudit.set(false);
  }

  protected openRecordDialog(): void {
    this.amendingTx.set(null);
    this.formDialogOpen.set(true);
  }

  protected openAmendDialog(tx: TransactionListItem): void {
    if (!tx.can_amend) {
      return;
    }
    this.amendingTx.set(tx);
    this.formDialogOpen.set(true);
  }

  protected openDeleteDialog(tx: TransactionListItem): void {
    if (tx.can_delete) {
      this.deletingTx.set(tx);
    }
  }

  protected onCategoriesChanged(nextCategories: readonly CategoryResponse[]): void {
    this.categoriesResource.set({ items: nextCategories });
  }

  protected onTransactionSaved(): void {
    this.closeDialogs();
    this.refreshFeed();
  }

  protected onTransactionDeleted(outcome: DeleteTransactionOutcome): void {
    this.deletingTx.set(null);
    this.staleNotice.set(outcome.staleReason);
    this.refreshFeed();
  }

  protected onTransactionStale(reason: StaleTransactionReason): void {
    this.closeDialogs();
    this.staleNotice.set(reason);
    this.refreshFeed();
  }

  protected async loadMore(): Promise<void> {
    const start = this.pages();
    if (!start.next_cursor || this.loadingMore()) {
      return;
    }

    this.loadingMore.set(true);
    try {
      const page = await this.api.listTransactions({
        ...this.listParams(),
        cursor: start.next_cursor,
      });
      // A first-page (re)load replaced `pages` meanwhile: this page belongs to a stale query.
      if (this.pages() === start) {
        this.pages.set({ ...page, items: [...start.items, ...page.items] });
      }
    } catch (err: unknown) {
      if (this.pages() === start) {
        this.loadMoreError.set(this.eviction.localize(err));
      }
    }
    if (this.pages() === start) {
      this.loadingMore.set(false);
    }
  }

  protected closeDialogs(): void {
    this.categoriesDialogOpen.set(false);
    this.formDialogOpen.set(false);
    this.amendingTx.set(null);
    this.deletingTx.set(null);
  }

  private refreshFeed(): void {
    this.feedResource.reload();
  }

  private filterSignal<T>(empty: T, initial = empty): WritableSignal<T> {
    return linkedSignal<string | undefined, T>({
      source: this.feedKey,
      computation: (key, prev) => {
        if (prev === undefined) {
          return initial;
        }
        return prev.source !== undefined && key !== undefined ? empty : prev.value;
      },
    });
  }
}
