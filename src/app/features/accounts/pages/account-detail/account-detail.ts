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
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { AccountBadge } from '../../../../shared/components/account-badge/account-badge';
import { CursorPagination } from '../../../../shared/components/cursor-pagination/cursor-pagination';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { LineChart } from '../../../../shared/components/line-chart/line-chart';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { CursorPageResponse } from '../../../../shared/models/financial';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { AccountFormDialog } from '../../components/account-form-dialog/account-form-dialog';
import type { AccountResponse, AccountSnapshotResponse } from '../../models/accounts-dto';
import { AccountsApi } from '../../services/accounts-api';
import { canManageAccount } from '../../utils/account-policy';
import { computeCreditUtilizationPercent, snapshotChartPoints } from '../../utils/chart-scale';

type SnapshotPage = CursorPageResponse<AccountSnapshotResponse>;

@Component({
  selector: 'app-account-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccountBadge,
    AccountFormDialog,
    CursorPagination,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmTableImports,
    LineChart,
    MoneyDisplay,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './account-detail.html',
  styleUrl: './account-detail.css',
})
export class AccountDetail {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(AccountsApi);

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  /** A workspace switch leaves the detail page, so loads are tied to the version it opened with. */
  private readonly openedAtSwitchVersion = this.workspaceStore.switchVersion();

  protected readonly eviction = new FamilyEviction();
  protected readonly accountId = computed(() => this.paramMap().get('accountId') ?? '');

  /** Account id when the page may load, otherwise `undefined`. */
  private readonly loadKey = computed(() => {
    const accountId = this.accountId();
    const canLoad =
      this.workspaceStore.activeFamilyId() !== null &&
      this.workspaceStore.canAccessAccounts() &&
      this.workspaceStore.switchVersion() === this.openedAtSwitchVersion &&
      !this.eviction.code();
    return canLoad && accountId ? accountId : undefined;
  });

  private readonly accountResource = httpResource<AccountResponse>(() => {
    const accountId = this.loadKey();
    return accountId ? this.api.accountRequest(accountId) : undefined;
  });

  private readonly firstPageResource = httpResource<SnapshotPage>(() => {
    const accountId = this.loadKey();
    return accountId ? this.api.snapshotsRequest(accountId) : undefined;
  });

  /** First page plus the pages appended by "Load more"; resets with the first page. */
  private readonly pages = linkedSignal<SnapshotPage | undefined, SnapshotPage>({
    source: () => (this.firstPageResource.hasValue() ? this.firstPageResource.value() : undefined),
    computation: (page) => page ?? { items: [], next_cursor: null, has_more: false },
  });
  protected readonly loadingMore = linkedSignal(() => {
    this.loadKey();
    return false;
  });
  private readonly loadMoreError = linkedSignal<string | null>(() => {
    this.loadKey();
    return null;
  });

  private readonly loadError = computed(
    () => this.accountResource.error() ?? this.firstPageResource.error(),
  );
  protected readonly unavailableCode = computed(() => {
    const err = this.loadError();
    return err instanceof ApiHttpError &&
      (err.code === 'ACCOUNT_NOT_FOUND' || err.code === 'ACCOUNT_DELETED')
      ? err.code
      : null;
  });
  private readonly loadErrorMessage = this.eviction.errorMessage(this.loadError);
  protected readonly errorMessage = computed(
    () => this.loadMoreError() ?? this.loadErrorMessage(),
  );

  /** Shown only once both the account and its first snapshot page loaded. */
  protected readonly account = computed(() =>
    this.accountResource.hasValue() && !this.loadError() ? this.accountResource.value() : null,
  );
  protected readonly snapshots = computed(() => this.pages().items);
  protected readonly hasMoreSnapshots = computed(() => this.pages().has_more);
  protected readonly loading = computed(
    () => this.accountResource.isLoading() || this.firstPageResource.isLoading(),
  );
  protected readonly editDialogOpen = signal(false);
  protected readonly selectedSnapshotId = signal<string | null>(null);

  protected readonly canManage = computed(() => {
    const acc = this.account();
    return (
      acc !== null &&
      canManageAccount(
        acc,
        this.workspaceStore.activeRole(),
        this.workspaceStore.activeMemberId(),
        this.workspaceStore.canManageOwnAccounts(),
      )
    );
  });

  protected readonly utilizationPct = computed(() => {
    const acc = this.account();
    return acc
      ? computeCreditUtilizationPercent(acc.current_balance.amount, acc.credit_limit?.amount ?? null)
      : null;
  });

  protected readonly chartPoints = computed(() => snapshotChartPoints(this.snapshots()));

  protected readonly activeSnapshot = computed(() => {
    const list = this.snapshots();
    const pickedId = this.selectedSnapshotId();
    return list.find((item) => item.id === pickedId) ?? list[0] ?? null;
  });

  constructor() {
    this.eviction.watch(this.loadError);
    effect(() => {
      const switched = this.workspaceStore.switchVersion() !== this.openedAtSwitchVersion;
      if (switched && !this.eviction.code()) {
        untracked(() => void this.router.navigate(['/workspace/accounts']));
      }
    });
  }

  protected onAccountUpdated(updated: AccountResponse): void {
    this.accountResource.set(updated);
    this.editDialogOpen.set(false);
  }

  protected async loadMoreSnapshots(): Promise<void> {
    const cursor = this.pages().next_cursor;
    const accountId = this.loadKey();
    if (!cursor || !accountId || this.loadingMore()) {
      return;
    }

    this.loadingMore.set(true);
    try {
      const page = await this.api.listSnapshots(accountId, cursor);
      if (this.loadKey() === accountId) {
        this.pages.update((prev) => ({ ...page, items: [...prev.items, ...page.items] }));
      }
    } catch (err: unknown) {
      if (this.loadKey() === accountId) {
        this.loadMoreError.set(this.eviction.localize(err));
      }
    }
    // A reload for another key has already reset loadingMore; a stale page must not touch it.
    if (this.loadKey() === accountId) {
      this.loadingMore.set(false);
    }
  }

  protected recoverToRemaining(): void {
    void this.router.navigate(['/workspace/accounts']);
  }
}
