import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { firstValueFrom } from 'rxjs';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { AccountBadge } from '../../../../shared/components/account-badge/account-badge';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import type { AccountKind } from '../../../../shared/models/financial';
import type { MemberLookupItem } from '../../../../shared/models/member-lookup';
import { FamilyMembersLookup } from '../../../../shared/services/family-members-lookup';
import { isFamilyEvictionError } from '../../../../shared/utils/family-eviction';
import { AccountFormDialog } from '../../components/account-form-dialog/account-form-dialog';
import { DeleteAccountDialog } from '../../components/delete-account-dialog/delete-account-dialog';
import type { AccountResponse } from '../../models/accounts-dto';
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
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);

  private requestCounter = 0;
  private skipSwitchVersion: number | null = null;

  protected readonly kindFilters = KIND_FILTERS;

  protected readonly accounts = signal<readonly AccountResponse[]>([]);
  protected readonly members = signal<readonly MemberLookupItem[]>([]);
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly evictedCode = signal<string | null>(null);
  protected readonly hasRemainingWorkspace = signal(false);
  protected readonly kindFilter = signal<KindFilter>('all');
  protected readonly includeDeleted = signal(false);

  protected readonly formDialogOpen = signal(false);
  protected readonly editingAccount = signal<AccountResponse | null>(null);
  protected readonly deletingAccount = signal<AccountResponse | null>(null);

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

  protected readonly memberNameMap = computed(() => {
    const map = new Map<string, string>();
    for (const member of this.members()) {
      map.set(member.id, member.display_name);
    }
    return map;
  });

  protected readonly visibleAccounts = computed(() => {
    const filter = this.kindFilter();
    const list = this.accounts();
    if (filter === 'all') {
      return list;
    }
    return list.filter((acc) => acc.kind === filter);
  });

  constructor() {
    effect(() => {
      const familyId = this.workspaceStore.activeFamilyId();
      const switchVer = this.workspaceStore.switchVersion();
      const includeDel = this.includeDeleted();
      const canAccess = this.workspaceStore.canAccessAccounts();

      if (this.skipSwitchVersion !== null && this.skipSwitchVersion === switchVer) {
        return;
      }
      this.skipSwitchVersion = null;
      this.closeDialogs();

      if (!familyId || !canAccess) {
        this.accounts.set([]);
        this.members.set([]);
        this.loading.set(false);
        this.errorMessage.set(null);
        return;
      }

      void this.loadPortfolio(familyId, includeDel);
    });
  }

  protected filterLabelKey(filter: KindFilter): TranslationKey {
    return filter === 'all' ? 'accounts.filterAll' : (`accounts.kind.${filter}` as const);
  }

  protected setKindFilter(filter: KindFilter): void {
    this.kindFilter.set(filter);
  }

  protected onIncludeDeletedChange(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      this.includeDeleted.set(target.checked);
    }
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
    this.formDialogOpen.set(false);
    this.editingAccount.set(null);
    this.accounts.update((prev) => {
      const exists = prev.some((item) => item.id === saved.id);
      if (exists) {
        return prev.map((item) => (item.id === saved.id ? saved : item));
      }
      return [saved, ...prev];
    });
  }

  protected onAccountDeleted(accountId: string): void {
    this.deletingAccount.set(null);
    if (this.includeDeleted()) {
      const familyId = this.workspaceStore.activeFamilyId();
      if (familyId) {
        void this.loadPortfolio(familyId, true);
      }
      return;
    }
    this.accounts.update((prev) => prev.filter((item) => item.id !== accountId));
  }

  protected recoverToRemaining(): void {
    this.evictedCode.set(null);
    this.skipSwitchVersion = null;
    const nextId = this.workspaceStore.activeFamilyId();
    if (nextId && this.workspaceStore.canAccessAccounts()) {
      void this.loadPortfolio(nextId, this.includeDeleted());
    }
  }

  protected goToOnboarding(): void {
    void this.router.navigate(['/onboarding']);
  }

  protected closeDialogs(): void {
    this.formDialogOpen.set(false);
    this.editingAccount.set(null);
    this.deletingAccount.set(null);
  }

  private async loadPortfolio(familyId: string, includeDeleted: boolean): Promise<void> {
    const seq = ++this.requestCounter;
    this.loading.set(true);
    this.errorMessage.set(null);
    this.evictedCode.set(null);
    this.accounts.set([]);

    void this.loadMembersQuietly(familyId, seq);

    try {
      const response = await firstValueFrom(this.api.listAccounts(includeDeleted));
      if (seq !== this.requestCounter) {
        return;
      }
      this.accounts.set(response.items);
    } catch (err: unknown) {
      if (seq !== this.requestCounter) {
        return;
      }
      if (isFamilyEvictionError(err)) {
        const remainingId = this.workspaceStore.evictFamily(familyId);
        this.skipSwitchVersion = this.workspaceStore.switchVersion();
        this.hasRemainingWorkspace.set(remainingId !== null);
        this.evictedCode.set(err instanceof ApiHttpError ? err.code : 'FAMILY_DELETED');
        return;
      }
      const message =
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err);
      this.errorMessage.set(message);
    } finally {
      if (seq === this.requestCounter) {
        this.loading.set(false);
      }
    }
  }

  private async loadMembersQuietly(familyId: string, seq: number): Promise<void> {
    try {
      const response = await firstValueFrom(this.membersLookup.listActiveMembers(familyId));
      if (seq === this.requestCounter) {
        this.members.set(response.items);
      }
    } catch {
      // Optional member display lookup never blocks account portfolio rendering.
    }
  }
}
