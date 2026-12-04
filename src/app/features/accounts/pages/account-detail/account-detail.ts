import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { firstValueFrom } from 'rxjs';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { AccountBadge } from '../../../../shared/components/account-badge/account-badge';
import { CursorPagination } from '../../../../shared/components/cursor-pagination/cursor-pagination';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { isFamilyEvictionError } from '../../../../shared/utils/family-eviction';
import { AccountFormDialog } from '../../components/account-form-dialog/account-form-dialog';
import type { AccountResponse, AccountSnapshotResponse } from '../../models/accounts-dto';
import { AccountsApi } from '../../services/accounts-api';
import { canManageAccount } from '../../utils/account-policy';
import {
  buildSnapshotChartGeometry,
  computeCreditUtilizationPercent,
} from '../../utils/chart-scale';

const CHART_WIDTH = 640;
const CHART_HEIGHT = 210;
const CHART_PAD_X = 48;
const CHART_PAD_Y = 26;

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
  private readonly i18n = inject(I18nService);

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  private requestCounter = 0;
  private skipSwitchVersion: number | null = null;
  private initialSwitchVersion: number | null = null;

  protected readonly chartWidth = CHART_WIDTH;
  protected readonly chartHeight = CHART_HEIGHT;
  protected readonly chartPadX = CHART_PAD_X;
  protected readonly chartPadY = CHART_PAD_Y;

  protected readonly accountId = computed(() => this.paramMap().get('accountId') ?? '');
  protected readonly account = signal<AccountResponse | null>(null);
  protected readonly snapshots = signal<readonly AccountSnapshotResponse[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly hasMoreSnapshots = signal(false);
  protected readonly loading = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly unavailableCode = signal<string | null>(null);
  protected readonly evictedCode = signal<string | null>(null);
  protected readonly hasRemainingWorkspace = signal(false);
  protected readonly editDialogOpen = signal(false);
  protected readonly selectedSnapshotId = signal<string | null>(null);

  protected readonly canManage = computed(() => {
    const acc = this.account();
    if (!acc) {
      return false;
    }
    return canManageAccount(
      acc,
      this.workspaceStore.activeRole(),
      this.workspaceStore.activeMemberId(),
      this.workspaceStore.canManageOwnAccounts(),
    );
  });

  protected readonly utilizationPct = computed(() => {
    const acc = this.account();
    return acc
      ? computeCreditUtilizationPercent(acc.current_balance.amount, acc.credit_limit?.amount ?? null)
      : null;
  });

  protected readonly chartGeometry = computed(() =>
    buildSnapshotChartGeometry(
      this.snapshots(),
      CHART_WIDTH,
      CHART_HEIGHT,
      CHART_PAD_X,
      CHART_PAD_Y,
    ),
  );

  protected readonly activeSnapshot = computed(() => {
    const list = this.snapshots();
    if (list.length === 0) {
      return null;
    }
    const pickedId = this.selectedSnapshotId();
    return list.find((item) => item.id === pickedId) ?? list[0];
  });

  constructor() {
    effect(() => {
      const familyId = this.workspaceStore.activeFamilyId();
      const switchVer = this.workspaceStore.switchVersion();
      const accId = this.accountId();
      const canAccess = this.workspaceStore.canAccessAccounts();

      if (this.skipSwitchVersion !== null && this.skipSwitchVersion === switchVer) {
        return;
      }
      this.skipSwitchVersion = null;

      if (this.initialSwitchVersion === null) {
        this.initialSwitchVersion = switchVer;
      } else if (switchVer !== this.initialSwitchVersion) {
        void this.router.navigate(['/workspace/accounts']);
        return;
      }

      if (!familyId || !accId || !canAccess) {
        this.account.set(null);
        this.snapshots.set([]);
        this.loadingMore.set(false);
        return;
      }

      void this.loadAccountAndSnapshots(familyId, accId);
    });
  }

  protected shortIso(raw: string): string {
    return raw.slice(0, 10);
  }

  protected onAccountUpdated(updated: AccountResponse): void {
    this.account.set(updated);
    this.editDialogOpen.set(false);
  }

  protected async loadMoreSnapshots(): Promise<void> {
    const cursor = this.nextCursor();
    const accId = this.accountId();
    if (!cursor || !accId || this.loadingMore()) {
      return;
    }

    const seq = this.requestCounter;
    this.loadingMore.set(true);
    try {
      const page = await firstValueFrom(this.api.listSnapshots(accId, cursor, 24));
      if (seq !== this.requestCounter) {
        return;
      }
      this.snapshots.update((prev) => [...prev, ...page.items]);
      this.nextCursor.set(page.next_cursor);
      this.hasMoreSnapshots.set(page.has_more);
    } catch (err: unknown) {
      if (seq !== this.requestCounter) {
        return;
      }
      const message =
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err);
      this.errorMessage.set(message);
    } finally {
      if (seq === this.requestCounter) {
        this.loadingMore.set(false);
      }
    }
  }

  protected recoverToRemaining(): void {
    this.evictedCode.set(null);
    this.skipSwitchVersion = null;
    this.initialSwitchVersion = this.workspaceStore.switchVersion();
    void this.router.navigate(['/workspace/accounts']);
  }

  protected goToOnboarding(): void {
    void this.router.navigate(['/onboarding']);
  }

  private async loadAccountAndSnapshots(familyId: string, accountId: string): Promise<void> {
    // Bumping the counter orphans any in-flight load-more, whose `finally` will then skip the reset.
    const seq = ++this.requestCounter;
    this.loading.set(true);
    this.loadingMore.set(false);
    this.errorMessage.set(null);
    this.unavailableCode.set(null);
    this.evictedCode.set(null);
    this.account.set(null);
    this.snapshots.set([]);
    this.nextCursor.set(null);
    this.hasMoreSnapshots.set(false);

    try {
      const [acc, page] = await Promise.all([
        firstValueFrom(this.api.getAccount(accountId)),
        firstValueFrom(this.api.listSnapshots(accountId, null, 24)),
      ]);
      if (seq !== this.requestCounter) {
        return;
      }
      this.account.set(acc);
      this.snapshots.set(page.items);
      this.nextCursor.set(page.next_cursor);
      this.hasMoreSnapshots.set(page.has_more);
      this.selectedSnapshotId.set(page.items[0]?.id ?? null);
    } catch (err: unknown) {
      if (seq !== this.requestCounter) {
        return;
      }
      this.handleLoadError(err, familyId);
    } finally {
      if (seq === this.requestCounter) {
        this.loading.set(false);
      }
    }
  }

  private handleLoadError(err: unknown, familyId: string): void {
    if (isFamilyEvictionError(err)) {
      const remainingId = this.workspaceStore.evictFamily(familyId);
      this.skipSwitchVersion = this.workspaceStore.switchVersion();
      this.hasRemainingWorkspace.set(remainingId !== null);
      this.evictedCode.set(err instanceof ApiHttpError ? err.code : 'FAMILY_DELETED');
      return;
    }

    if (
      err instanceof ApiHttpError &&
      (err.code === 'ACCOUNT_NOT_FOUND' || err.code === 'ACCOUNT_DELETED')
    ) {
      this.unavailableCode.set(err.code);
      this.errorMessage.set(err.localizedMessage);
      return;
    }

    const message =
      err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err);
    this.errorMessage.set(message);
  }
}
