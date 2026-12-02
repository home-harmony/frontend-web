import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { firstValueFrom } from 'rxjs';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CursorPagination } from '../../../../shared/components/cursor-pagination/cursor-pagination';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { AccountLookupItem } from '../../../../shared/models/account-lookup';
import type { TransactionKind } from '../../../../shared/models/financial';
import { AccountsLookup } from '../../../../shared/services/accounts-lookup';
import { isFamilyEvictionError } from '../../../../shared/utils/family-eviction';
import { CategoriesDialog } from '../../components/categories-dialog/categories-dialog';
import {
  DeleteTransactionDialog,
  type DeleteTransactionOutcome,
} from '../../components/delete-transaction-dialog/delete-transaction-dialog';
import { TransactionFormDialog } from '../../components/transaction-form-dialog/transaction-form-dialog';
import type {
  CategoryResponse,
  ListTransactionsParams,
  StaleTransactionReason,
  TransactionResponse,
} from '../../models/ledger-dto';
import { LedgerApi } from '../../services/ledger-api';
import {
  canMutateTransaction,
  collectSupersededTransactionIds,
  toUtcEndOfDay,
  toUtcStartOfDay,
} from '../../utils/ledger-policy';

const PAGE_LIMIT = 25;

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
    TransactionFormDialog,
    TranslatePipe,
  ],
  templateUrl: './transactions-feed.html',
  styleUrl: './transactions-feed.css',
})
export class TransactionsFeed {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(LedgerApi);
  private readonly accountsLookup = inject(AccountsLookup);
  private readonly i18n = inject(I18nService);

  private readonly queryParamMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  private feedRequestCounter = 0;
  private lookupRequestCounter = 0;
  private lastLoadedFamilyKey: string | null = null;
  private skipSwitchVersion: number | null = null;

  protected readonly filterKinds = FILTER_KINDS;

  protected readonly transactions = signal<readonly TransactionResponse[]>([]);
  protected readonly accounts = signal<readonly AccountLookupItem[]>([]);
  protected readonly categories = signal<readonly CategoryResponse[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly hasMore = signal(false);
  protected readonly loading = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly staleNotice = signal<StaleTransactionReason | null>(null);
  protected readonly evictedCode = signal<string | null>(null);
  protected readonly hasRemainingWorkspace = signal(false);

  protected readonly kindFilter = signal<TransactionKind | ''>('');
  protected readonly accountFilter = signal<string>('');
  protected readonly categoryFilter = signal<string>('');
  protected readonly fromDate = signal('');
  protected readonly toDate = signal('');
  protected readonly includeAudit = signal(false);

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
   * The lookup includes soft-deleted accounts so history rows keep their names and the LD-21 ownership
   * check can resolve deleted own accounts. The filter dropdown offers active accounts, plus a deleted
   * one only while it is the applied filter (e.g. deep-linked via `?accountId=`).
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

  protected readonly accountOwnerById = computed(
    () => new Map(this.accounts().map((acc) => [acc.id, acc.owner_member_id] as const)),
  );

  protected readonly supersededIds = computed(() =>
    collectSupersededTransactionIds(this.transactions()),
  );

  constructor() {
    effect(() => {
      const routeAccountId = this.queryParamMap().get('accountId') ?? '';
      if (routeAccountId) {
        this.accountFilter.set(routeAccountId);
      }
    });

    effect(() => {
      const familyId = this.workspaceStore.activeFamilyId();
      const switchVer = this.workspaceStore.switchVersion();
      const canAccess = this.workspaceStore.canAccessLedger();

      if (this.skipSwitchVersion !== null && this.skipSwitchVersion === switchVer) {
        return;
      }
      this.skipSwitchVersion = null;

      if (!familyId || !canAccess) {
        this.resetAllState();
        this.lastLoadedFamilyKey = null;
        return;
      }

      const familyKey = `${familyId}:${switchVer}`;
      if (this.lastLoadedFamilyKey !== familyKey) {
        if (this.lastLoadedFamilyKey !== null) {
          untracked(() => this.resetFiltersOnWorkspaceSwitch());
        }
        this.lastLoadedFamilyKey = familyKey;
        this.closeDialogs();
        this.staleNotice.set(null);
        void this.loadLookups(familyId);
      }

      const params = this.buildListParams();
      void this.loadTransactionsFirstPage(familyId, params);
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

  protected isSuperseded(tx: TransactionResponse): boolean {
    return this.supersededIds().has(tx.id);
  }

  protected canMutate(tx: TransactionResponse): boolean {
    return canMutateTransaction(
      tx,
      this.workspaceStore.activeMemberId(),
      this.workspaceStore.canRecordOwnTransactions(),
      this.workspaceStore.canRecordAnyTransaction(),
      this.supersededIds(),
      this.accountOwnerById(),
    );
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

  protected openAmendDialog(tx: TransactionResponse): void {
    if (!this.canMutate(tx)) {
      return;
    }
    this.amendingTx.set(tx);
    this.formDialogOpen.set(true);
  }

  protected onCategoriesChanged(nextCategories: readonly CategoryResponse[]): void {
    this.categories.set(nextCategories);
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
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore()) {
      return;
    }

    const seq = this.feedRequestCounter;
    this.loadingMore.set(true);
    try {
      const page = await firstValueFrom(
        this.api.listTransactions({
          ...this.buildListParams(),
          cursor,
        }),
      );
      if (seq !== this.feedRequestCounter) {
        return;
      }
      this.transactions.update((prev) => [...prev, ...page.items]);
      this.nextCursor.set(page.next_cursor);
      this.hasMore.set(page.has_more);
    } catch (err: unknown) {
      if (seq !== this.feedRequestCounter) {
        return;
      }
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    } finally {
      if (seq === this.feedRequestCounter) {
        this.loadingMore.set(false);
      }
    }
  }

  protected recoverToRemaining(): void {
    this.evictedCode.set(null);
    this.skipSwitchVersion = null;
    this.lastLoadedFamilyKey = null;
    const nextId = this.workspaceStore.activeFamilyId();
    if (nextId && this.workspaceStore.canAccessLedger()) {
      void this.loadLookups(nextId);
      void this.loadTransactionsFirstPage(nextId, this.buildListParams());
    }
  }

  protected goToOnboarding(): void {
    void this.router.navigate(['/onboarding']);
  }

  protected closeDialogs(): void {
    this.categoriesDialogOpen.set(false);
    this.formDialogOpen.set(false);
    this.amendingTx.set(null);
    this.deletingTx.set(null);
  }

  private refreshFeed(): void {
    const familyId = this.workspaceStore.activeFamilyId();
    if (familyId && this.workspaceStore.canAccessLedger()) {
      void this.loadTransactionsFirstPage(familyId, this.buildListParams());
    }
  }

  private buildListParams(): ListTransactionsParams {
    return {
      limit: PAGE_LIMIT,
      kind: this.kindFilter() || null,
      account: this.accountFilter() || null,
      category: this.categoryFilter() || null,
      from: toUtcStartOfDay(this.fromDate()),
      to: toUtcEndOfDay(this.toDate()),
      include_audit: this.includeAudit(),
    };
  }

  private resetFiltersOnWorkspaceSwitch(): void {
    this.kindFilter.set('');
    this.accountFilter.set('');
    this.categoryFilter.set('');
    this.fromDate.set('');
    this.toDate.set('');
    this.includeAudit.set(false);
  }

  private resetAllState(): void {
    this.transactions.set([]);
    this.accounts.set([]);
    this.categories.set([]);
    this.nextCursor.set(null);
    this.hasMore.set(false);
    this.loading.set(false);
    this.loadingMore.set(false);
    this.errorMessage.set(null);
  }

  private async loadLookups(familyId: string): Promise<void> {
    const seq = ++this.lookupRequestCounter;
    this.accounts.set([]);
    this.categories.set([]);

    const accountsPromise = this.workspaceStore.canAccessAccounts()
      ? firstValueFrom(this.accountsLookup.listAccounts(true))
      : Promise.resolve({ items: [] });

    const [accResult, catResult] = await Promise.allSettled([
      accountsPromise,
      firstValueFrom(this.api.listCategories()),
    ]);
    if (seq !== this.lookupRequestCounter || this.workspaceStore.activeFamilyId() !== familyId) {
      return;
    }
    if (accResult.status === 'fulfilled') {
      this.accounts.set(accResult.value.items);
    }
    if (catResult.status === 'fulfilled') {
      this.categories.set(catResult.value.items);
    }
  }

  private async loadTransactionsFirstPage(
    familyId: string,
    params: ListTransactionsParams,
  ): Promise<void> {
    // Bumping the counter orphans any in-flight load-more, whose `finally` will then skip the reset.
    const seq = ++this.feedRequestCounter;
    this.loading.set(true);
    this.loadingMore.set(false);
    this.errorMessage.set(null);
    this.evictedCode.set(null);
    this.transactions.set([]);
    this.nextCursor.set(null);
    this.hasMore.set(false);

    try {
      const page = await firstValueFrom(this.api.listTransactions(params));
      if (seq !== this.feedRequestCounter) {
        return;
      }
      this.transactions.set(page.items);
      this.nextCursor.set(page.next_cursor);
      this.hasMore.set(page.has_more);
    } catch (err: unknown) {
      if (seq === this.feedRequestCounter) {
        this.handleFeedError(err, familyId);
      }
    } finally {
      if (seq === this.feedRequestCounter) {
        this.loading.set(false);
      }
    }
  }

  private handleFeedError(err: unknown, familyId: string): void {
    if (isFamilyEvictionError(err)) {
      const remainingId = this.workspaceStore.evictFamily(familyId);
      this.skipSwitchVersion = this.workspaceStore.switchVersion();
      this.hasRemainingWorkspace.set(remainingId !== null);
      this.evictedCode.set(err instanceof ApiHttpError ? err.code : 'FAMILY_DELETED');
      return;
    }
    this.errorMessage.set(
      err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
    );
  }
}
