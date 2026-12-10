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
import { RouterLink } from '@angular/router';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { AccountBadge } from '../../../../shared/components/account-badge/account-badge';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { AccountKind } from '../../../../shared/models/financial';
import type { ListMemberLookupResponse } from '../../../../shared/models/member-lookup';
import { FamilyMembersLookup } from '../../../../shared/services/family-members-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { AccountFormDialog } from '../../components/account-form-dialog/account-form-dialog';
import { DeleteAccountDialog } from '../../components/delete-account-dialog/delete-account-dialog';
import type { AccountResponse, ListAccountsResponse } from '../../models/accounts-dto';
import { AccountsApi } from '../../services/accounts-api';
import { canAssignAccountOwner, canManageAccount } from '../../utils/account-policy';
import { computeCreditUtilizationPercent } from '../../utils/chart-scale';

type KindFilter = 'all' | AccountKind;

const KIND_FILTERS: readonly KindFilter[] = [
  'all',
  'debit_card',
  'credit_card',
  'bank_account',
  'cash',
] as const;

@Component({
  selector: 'app-accounts-portfolio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccountBadge,
    AccountFormDialog,
    DeleteAccountDialog,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    MoneyDisplay,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './accounts-portfolio.html',
  styleUrl: './accounts-portfolio.css',
})
export class AccountsPortfolio {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(AccountsApi);
  private readonly membersLookup = inject(FamilyMembersLookup);

  protected readonly kindFilters = KIND_FILTERS;
  protected readonly kindFilter = signal<KindFilter>('all');
  protected readonly includeDeleted = signal(false);

  protected readonly formDialogOpen = signal(false);
  protected readonly editingAccount = signal<AccountResponse | null>(null);
  protected readonly deletingAccount = signal<AccountResponse | null>(null);

  /** Holds requests back while the 410 recovery card is shown. */
  protected readonly eviction = new FamilyEviction();

  /** Active family id when the page may load accounts, otherwise `undefined`. */
  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canAccessAccounts() && !this.eviction.code()
      ? familyId
      : undefined;
  });

  private readonly accountsResource = httpResource<ListAccountsResponse>(() =>
    this.loadKey() ? this.api.listRequest(this.includeDeleted()) : undefined,
  );

  // Optional display lookup: its failure never blocks the portfolio.
  private readonly membersResource = httpResource<ListMemberLookupResponse>(() => {
    const familyId = this.loadKey();
    return familyId ? this.membersLookup.activeMembersRequest(familyId) : undefined;
  });

  protected readonly accounts = computed<readonly AccountResponse[]>(() =>
    this.accountsResource.hasValue() ? this.accountsResource.value().items : [],
  );
  protected readonly members = computed(() =>
    this.membersResource.hasValue() ? this.membersResource.value().items : [],
  );
  protected readonly loading = this.accountsResource.isLoading;
  protected readonly errorMessage = this.eviction.errorMessage(this.accountsResource.error);

  protected readonly canCreate = computed(() => this.workspaceStore.canManageOwnAccounts());
  protected readonly canAssignOwner = computed(() =>
    canAssignAccountOwner(this.workspaceStore.activeRole()),
  );
  protected readonly showScopedNotice = computed(
    () => this.workspaceStore.canAccessAccounts() && !this.workspaceStore.canViewAllAccounts(),
  );
  protected readonly homeCurrency = computed(
    () => this.workspaceStore.activeWorkspace()?.family.home_currency ?? 'MDL',
  );

  protected readonly memberNameMap = computed(
    () => new Map(this.members().map((member) => [member.id, member.display_name])),
  );

  protected readonly visibleAccounts = computed(() => {
    const filter = this.kindFilter();
    const list = this.accounts();
    return filter === 'all' ? list : list.filter((acc) => acc.kind === filter);
  });

  constructor() {
    this.eviction.watch(this.accountsResource.error);
    // A workspace switch or a new list query invalidates any open dialog.
    effect(() => {
      this.loadKey();
      this.includeDeleted();
      untracked(() => this.closeDialogs());
    });
  }

  protected filterLabelKey(filter: KindFilter): TranslationKey {
    return filter === 'all' ? 'accounts.filterAll' : (`accounts.kind.${filter}` as const);
  }

  protected canManage(account: AccountResponse): boolean {
    return canManageAccount(
      account,
      this.workspaceStore.activeRole(),
      this.workspaceStore.activeMemberId(),
      this.workspaceStore.canManageOwnAccounts(),
    );
  }

  protected ownerNameFor(memberId: string): string | null {
    return this.memberNameMap().get(memberId) ?? null;
  }

  protected utilizationPercent(account: AccountResponse): number | null {
    return computeCreditUtilizationPercent(
      account.current_balance.amount,
      account.credit_limit?.amount ?? null,
    );
  }

  protected openCreateDialog(): void {
    this.editingAccount.set(null);
    this.formDialogOpen.set(true);
  }

  protected openEditDialog(account: AccountResponse): void {
    this.editingAccount.set(account);
    this.formDialogOpen.set(true);
  }

  protected onAccountSaved(saved: AccountResponse): void {
    this.closeDialogs();
    const prev = this.accounts();
    const items = prev.some((item) => item.id === saved.id)
      ? prev.map((item) => (item.id === saved.id ? saved : item))
      : [saved, ...prev];
    this.accountsResource.set({ items });
  }

  protected onAccountDeleted(accountId: string): void {
    this.deletingAccount.set(null);
    if (this.includeDeleted()) {
      this.accountsResource.reload();
      return;
    }
    this.accountsResource.set({ items: this.accounts().filter((item) => item.id !== accountId) });
  }

  protected closeDialogs(): void {
    this.formDialogOpen.set(false);
    this.editingAccount.set(null);
    this.deletingAccount.set(null);
  }
}
