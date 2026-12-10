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
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmTableImports } from '@spartan-ng/helm/table';
import type { Permission, Role } from '../../../../core/context/models/rbac';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { EditMemberRoleDialog } from '../../components/edit-member-role-dialog/edit-member-role-dialog';
import { InviteMemberDialog } from '../../components/invite-member-dialog/invite-member-dialog';
import { RemoveMemberDialog } from '../../components/remove-member-dialog/remove-member-dialog';
import type { ListMembersResponse, MemberResponse } from '../../models/family-dto';
import { FamilyApi } from '../../services/family-api';

@Component({
  selector: 'app-members-directory',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EditMemberRoleDialog,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmTableImports,
    InviteMemberDialog,
    RemoveMemberDialog,
    TranslatePipe,
  ],
  templateUrl: './members-directory.html',
  styleUrl: './members-directory.css',
})
export class MembersDirectory {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(FamilyApi);

  protected readonly inviteDialogOpen = signal(false);
  protected readonly editingMember = signal<MemberResponse | null>(null);
  protected readonly removingMember = signal<MemberResponse | null>(null);

  /** Holds requests back while the 410 recovery card is shown. */
  protected readonly eviction = new FamilyEviction();

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && !this.eviction.code() ? familyId : undefined;
  });

  private readonly membersResource = httpResource<ListMembersResponse>(() => {
    const familyId = this.loadKey();
    return familyId ? this.api.membersRequest(familyId) : undefined;
  });

  protected readonly members = computed<readonly MemberResponse[]>(() =>
    this.membersResource.hasValue() ? this.membersResource.value().items : [],
  );
  protected readonly loading = this.membersResource.isLoading;
  protected readonly errorMessage = this.eviction.errorMessage(this.membersResource.error);

  protected readonly isOwner = computed(() => this.workspaceStore.activeRole() === 'owner');
  protected readonly familyName = computed(
    () => this.workspaceStore.activeWorkspace()?.family.name ?? '',
  );

  constructor() {
    this.eviction.watch(this.membersResource.error);
    // A workspace switch invalidates any open dialog.
    effect(() => {
      this.loadKey();
      untracked(() => {
        this.inviteDialogOpen.set(false);
        this.editingMember.set(null);
        this.removingMember.set(null);
      });
    });
  }

  protected roleKey(role: Role): TranslationKey {
    return `roles.${role}` as const;
  }

  protected presetKey(role: Role): TranslationKey {
    switch (role) {
      case 'owner':
        return 'members.presetOwner';
      case 'member':
        return 'members.presetMember';
      case 'child':
      case 'guest':
        return 'members.presetChild';
    }
  }

  protected permissionKey(permission: Permission): TranslationKey {
    return `permissions.${permission}` as const;
  }

  protected joinedDate(raw: string): string {
    return raw.slice(0, 10);
  }

  protected onMemberUpdated(updated: MemberResponse): void {
    this.membersResource.set({
      items: this.members().map((item) => (item.id === updated.id ? updated : item)),
    });
    this.editingMember.set(null);
  }

  protected onMemberRemoved(memberId: string): void {
    this.membersResource.set({ items: this.members().filter((item) => item.id !== memberId) });
    this.removingMember.set(null);
    this.membersResource.reload();
  }
}
