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
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { CursorPagination } from '../../../../shared/components/cursor-pagination/cursor-pagination';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { PercentDisplay } from '../../../../shared/components/percent-display/percent-display';
import { RadioGroup } from '../../../../shared/directives/radio-group';
import {
  type AccountLookupItem,
  parseListAccountLookupResponse,
} from '../../../../shared/models/account-lookup';
import { AccountsLookup } from '../../../../shared/services/accounts-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { DeleteGoalDialog } from '../../components/delete-goal-dialog/delete-goal-dialog';
import { GoalFormDialog } from '../../components/goal-form-dialog/goal-form-dialog';
import { RecordContributionDialog } from '../../components/record-contribution-dialog/record-contribution-dialog';
import {
  type GoalContributionPage,
  type GoalContributionResponse,
  type GoalResponse,
  type GoalStatus,
  parseGoalContributionPage,
  parseListGoalsResponse,
} from '../../models/goals-dto';
import { GoalsApi } from '../../services/goals-api';
import {
  canReverseContribution,
  contributionBadgeFor,
  eligibleContributionSourceAccounts,
  type GoalContributionBadge,
  goalPaceLabelKey,
  goalProgressBarWidth,
  goalStatusLabelKey,
  hasKnownGoalStatus,
  HEX_COLOR_PATTERN,
} from '../../utils/goals-policy';

type GoalFilter = 'all' | GoalStatus;

/** `/workspace/goals`, mock M19: savings goals portfolio, pace tracking, and contribution history. */
@Component({
  selector: 'app-goals-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CursorPagination,
    DeleteGoalDialog,
    FamilyDeletedCard,
    GoalFormDialog,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmTableImports,
    MoneyDisplay,
    PercentDisplay,
    RadioGroup,
    RecordContributionDialog,
    TranslatePipe,
  ],
  templateUrl: './goals-list.html',
  styleUrl: './goals-list.css',
})
export class GoalsList {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(GoalsApi);
  private readonly accountsLookup = inject(AccountsLookup);

  protected readonly eviction = new FamilyEviction();
  protected readonly filters: readonly GoalFilter[] = ['all', 'in_progress', 'achieved', 'cancelled'];
  protected readonly statusFilter = signal<GoalFilter>('all');

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canViewGoals() && !this.eviction.code()
      ? familyId
      : undefined;
  });

  protected readonly formDialogOpen = signal(false);
  protected readonly editingGoal = signal<GoalResponse | null>(null);
  protected readonly contributingGoal = signal<GoalResponse | null>(null);
  protected readonly deletingGoal = signal<GoalResponse | null>(null);
  protected readonly selectedHistoryId = linkedSignal<string | undefined, string | null>({
    source: () => this.loadKey(),
    computation: () => null,
  });

  private readonly actionError = signal<string | null>(null);
  protected readonly reversingId = signal<string | null>(null);
  private contributionStale = false;

  private readonly goalsResource = httpResource(
    () => (this.loadKey() ? this.api.listRequest() : undefined),
    { parse: parseListGoalsResponse },
  );

  private readonly accountsResource = httpResource(
    () =>
      this.loadKey() && this.workspaceStore.canAccessAccounts()
        ? this.accountsLookup.listRequest(true)
        : undefined,
    { parse: parseListAccountLookupResponse },
  );

  private readonly firstContributionsResource = httpResource(
    () => {
      const goalId = this.selectedHistoryId();
      return this.loadKey() && goalId ? this.api.contributionsRequest(goalId) : undefined;
    },
    { parse: parseGoalContributionPage },
  );

  private readonly contributionPages = linkedSignal<
    GoalContributionPage | undefined,
    GoalContributionPage
  >({
    source: () =>
      this.firstContributionsResource.hasValue()
        ? this.firstContributionsResource.value()
        : undefined,
    computation: (page) => page ?? { items: [], next_cursor: null, has_more: false },
  });

  protected readonly loadingMore = linkedSignal(() => {
    this.selectedHistoryId();
    this.loadKey();
    return false;
  });

  protected readonly goals = computed<readonly GoalResponse[]>(() =>
    this.goalsResource.hasValue() ? this.goalsResource.value().items : [],
  );
  protected readonly filteredGoals = computed(() => {
    const filter = this.statusFilter();
    const list = this.goals();
    return filter === 'all' ? list : list.filter((goal) => goal.status === filter);
  });

  protected readonly loading = this.goalsResource.isLoading;
  protected readonly accounts = computed<readonly AccountLookupItem[]>(() =>
    this.accountsResource.hasValue() ? this.accountsResource.value().items : [],
  );
  private readonly accountById = computed(
    () => new Map(this.accounts().map((account) => [account.id, account])),
  );

  protected readonly canManage = this.workspaceStore.canManageGoals;
  protected readonly canContribute = this.workspaceStore.canContributeToGoal;
  protected readonly isChild = computed(() => this.workspaceStore.activeRole() === 'child');
  protected readonly homeCurrency = computed(
    () => this.workspaceStore.activeWorkspace()?.family.home_currency ?? 'MDL',
  );

  protected readonly activeCount = computed(
    () => this.goals().filter((g) => g.status === 'in_progress').length,
  );
  protected readonly achievedCount = computed(
    () => this.goals().filter((g) => g.status === 'achieved').length,
  );
  protected readonly behindCount = computed(
    () => this.goals().filter((g) => g.status === 'in_progress' && g.pace === 'behind').length,
  );

  protected readonly historyGoal = computed(
    () => this.goals().find((g) => g.id === this.selectedHistoryId()) ?? null,
  );
  protected readonly contributions = computed(() => this.contributionPages().items);
  protected readonly hasMoreContributions = computed(() => this.contributionPages().has_more);
  protected readonly loadingHistory = this.firstContributionsResource.isLoading;

  protected readonly reversibleContributionId = computed(() => {
    const latest = this.contributions().find((c) => c.reversed_at === null);
    if (!latest) {
      return null;
    }
    const allowed = canReverseContribution(
      latest,
      this.accountById(),
      this.workspaceStore.activeMemberId(),
      this.canContribute(),
      this.workspaceStore.canRecordAnyTransaction(),
      this.workspaceStore.canRecordOwnTransactions(),
    );
    return allowed ? latest.id : null;
  });

  private readonly loadError = computed(
    () => this.goalsResource.error() ?? this.firstContributionsResource.error(),
  );
  private readonly loadErrorMessage = this.eviction.errorMessage(this.loadError);
  protected readonly errorMessage = computed(() => this.actionError() ?? this.loadErrorMessage());

  protected readonly statusLabelKey = goalStatusLabelKey;
  protected readonly paceLabelKey = goalPaceLabelKey;
  protected readonly barWidth = goalProgressBarWidth;
  protected readonly canEditGoal = hasKnownGoalStatus;
  protected readonly badgeFor = contributionBadgeFor;

  constructor() {
    this.eviction.watch(this.loadError);
    effect(() => {
      const lookupErr = this.accountsResource.error();
      untracked(() => this.eviction.handle(lookupErr));
    });
    effect(() => {
      this.loadKey();
      untracked(() => this.resetDialogs());
    });
  }

  protected filterLabelKey(filter: GoalFilter): TranslationKey {
    return `goals.filter.${filter}` as const;
  }

  protected safeHexColor(color: string | null): string | null {
    return color && HEX_COLOR_PATTERN.test(color) ? color : null;
  }

  protected accountLabel(accountId: string | null): string {
    if (!accountId) {
      return '—';
    }
    const account = this.accountById().get(accountId);
    if (!account) {
      return accountId.slice(0, 8);
    }
    return account.last_four ? `${account.name} ·${account.last_four}` : account.name;
  }

  protected contributionSourceLabel(contribution: GoalContributionResponse): string {
    if (contribution.source_account_id === null) {
      return '';
    }
    const from = this.accountLabel(contribution.source_account_id);
    return contribution.destination_account_id
      ? `${from} → ${this.accountLabel(contribution.destination_account_id)}`
      : from;
  }

  protected badgeLabelKey(badge: GoalContributionBadge): TranslationKey {
    return badge === 'unknown' ? 'common.unknownValue' : (`goals.ledger.${badge}` as const);
  }

  protected sourceAccountsFor(goal: GoalResponse): readonly AccountLookupItem[] {
    return eligibleContributionSourceAccounts(
      this.accounts(),
      goal.target_amount.currency,
      goal.linked_account_id,
      this.workspaceStore.activeMemberId(),
      this.workspaceStore.canRecordAnyTransaction(),
      this.workspaceStore.canRecordOwnTransactions(),
    );
  }

  protected openCreateDialog(): void {
    this.editingGoal.set(null);
    this.formDialogOpen.set(true);
  }

  protected openEditDialog(goal: GoalResponse): void {
    this.editingGoal.set(goal);
    this.formDialogOpen.set(true);
  }

  protected toggleHistory(goal: GoalResponse): void {
    this.actionError.set(null);
    this.selectedHistoryId.update((id) => (id === goal.id ? null : goal.id));
  }

  protected onGoalSaved(): void {
    this.formDialogOpen.set(false);
    this.editingGoal.set(null);
    this.goalsResource.reload();
  }

  protected onGoalDeleted(id: string): void {
    this.deletingGoal.set(null);
    if (this.selectedHistoryId() === id) {
      this.selectedHistoryId.set(null);
    }
    this.goalsResource.reload();
  }

  protected onContributionRecorded(): void {
    this.contributingGoal.set(null);
    this.goalsResource.reload();
    if (this.selectedHistoryId()) {
      this.firstContributionsResource.reload();
    }
  }

  protected onContributionStale(): void {
    this.contributionStale = true;
  }

  protected closeContributionDialog(): void {
    this.contributingGoal.set(null);
    if (this.contributionStale) {
      this.contributionStale = false;
      this.goalsResource.reload();
      this.accountsResource.reload();
    }
  }

  protected async loadMoreContributions(): Promise<void> {
    const goalId = this.selectedHistoryId();
    const cursor = this.contributionPages().next_cursor;
    const familyId = this.loadKey();
    if (!goalId || !cursor || !familyId || this.loadingMore()) {
      return;
    }
    this.loadingMore.set(true);
    try {
      const page = await this.api.listContributionsPage(goalId, cursor);
      if (this.loadKey() === familyId && this.selectedHistoryId() === goalId) {
        this.contributionPages.update((prev) => ({ ...page, items: [...prev.items, ...page.items] }));
      }
    } catch (err: unknown) {
      this.handleMutationError(err, familyId);
    } finally {
      if (this.loadKey() === familyId) {
        this.loadingMore.set(false);
      }
    }
  }

  protected async reverseContribution(
    goal: GoalResponse,
    contribution: GoalContributionResponse,
  ): Promise<void> {
    const familyId = this.loadKey();
    if (!familyId || this.reversingId()) {
      return;
    }
    this.reversingId.set(contribution.id);
    this.actionError.set(null);
    try {
      await this.api.reverseContribution(goal.id, contribution.id);
      if (this.loadKey() === familyId) {
        this.goalsResource.reload();
        this.firstContributionsResource.reload();
      }
    } catch (err: unknown) {
      this.handleMutationError(err, familyId);
    } finally {
      if (this.loadKey() === familyId) {
        this.reversingId.set(null);
      }
    }
  }

  private handleMutationError(err: unknown, familyId: string): void {
    if (!this.eviction.handle(err, familyId) && this.loadKey() === familyId) {
      this.actionError.set(this.eviction.localize(err));
    }
  }

  private resetDialogs(): void {
    this.formDialogOpen.set(false);
    this.editingGoal.set(null);
    this.contributingGoal.set(null);
    this.deletingGoal.set(null);
    this.actionError.set(null);
    this.reversingId.set(null);
    this.contributionStale = false;
  }
}
