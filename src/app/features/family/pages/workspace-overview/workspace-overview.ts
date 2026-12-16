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
import type { Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { InviteMemberDialog } from '../../components/invite-member-dialog/invite-member-dialog';
import type { FamilyResponse } from '../../models/family-dto';
import { FamilyApi } from '../../services/family-api';

@Component({
  selector: 'app-workspace-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    InviteMemberDialog,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './workspace-overview.html',
  styleUrl: './workspace-overview.css',
})
export class WorkspaceOverview {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(FamilyApi);

  protected readonly inviteDialogOpen = signal(false);

  /** Holds requests back while the 410 recovery card is shown. */
  protected readonly eviction = new FamilyEviction();

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && !this.eviction.code() ? familyId : undefined;
  });

  private readonly familyResource = httpResource<FamilyResponse>(() => {
    const familyId = this.loadKey();
    return familyId ? this.api.familyRequest(familyId) : undefined;
  });

  protected readonly family = computed(() =>
    this.familyResource.hasValue() ? this.familyResource.value() : null,
  );
  protected readonly loading = this.familyResource.isLoading;
  protected readonly errorMessage = this.eviction.errorMessage(this.familyResource.error);
  protected readonly isOwner = computed(() => this.workspaceStore.activeRole() === 'owner');

  protected readonly displayName = computed(
    () => this.family()?.name ?? this.workspaceStore.activeWorkspace()?.family.name ?? '',
  );
  protected readonly displayCurrency = computed(
    () =>
      this.family()?.home_currency ??
      this.workspaceStore.activeWorkspace()?.family.home_currency ??
      '',
  );
  protected readonly createdDate = computed(() => {
    const raw = this.family()?.created_at;
    return raw ? raw.slice(0, 10) : null;
  });

  protected readonly roadmapModules = computed(
    (): readonly {
      readonly labelKey: TranslationKey;
      readonly badgeKey: TranslationKey | null;
      readonly sprint: string;
      readonly route: string | null;
      readonly visible: boolean;
    }[] => {
      const role = this.workspaceStore.activeRole();
      return [
        this.buildModule('shell.nav.accounts', 'S3', '/workspace/accounts', this.workspaceStore.canAccessAccounts(), 'overview.hiddenRole'),
        this.buildModule('shell.nav.ledger', 'S3', '/workspace/transactions', this.workspaceStore.canAccessLedger(), 'overview.hiddenRole'),
        this.buildModule('shell.nav.debt', 'S4', '/workspace/loans', this.workspaceStore.canViewLoans(), role === 'child' ? 'overview.hiddenChild' : 'overview.hiddenRole'),
        this.buildModule('shell.nav.recurring', 'S6', '/workspace/recurring', this.workspaceStore.canViewRecurring(), role === 'child' ? 'overview.hiddenChild' : 'overview.hiddenRole'),
        this.buildModule('shell.nav.budget', 'S6', '/workspace/budget', this.workspaceStore.canViewBudget(), role === 'child' ? 'overview.hiddenChild' : 'overview.hiddenRole'),
        this.buildModule('shell.nav.goals', 'S6', '/workspace/goals', this.workspaceStore.canViewGoals(), 'overview.hiddenRole'),
      ];
    },
  );

  private buildModule(
    labelKey: TranslationKey,
    sprint: string,
    route: string,
    visible: boolean,
    hiddenBadgeKey: TranslationKey,
  ) {
    return {
      labelKey,
      badgeKey: visible ? ('overview.openModule' as const) : hiddenBadgeKey,
      sprint,
      route: visible ? route : null,
      visible,
    };
  }

  constructor() {
    this.eviction.watch(this.familyResource.error);
    effect(() => {
      this.loadKey();
      untracked(() => this.inviteDialogOpen.set(false));
    });
    // Keeps the switcher's family name and currency in step with the loaded profile.
    effect(() => {
      const loaded = this.family();
      if (loaded) {
        untracked(() => this.workspaceStore.applyFamilyProfileUpdate(loaded));
      }
    });
  }

  protected roleKey(role: Role): TranslationKey {
    return `roles.${role}` as const;
  }

  protected roleDescriptionKey(role: Role): TranslationKey {
    return `roles.description.${role}` as const;
  }

}
