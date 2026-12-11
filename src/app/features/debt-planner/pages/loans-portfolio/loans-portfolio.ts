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
import { I18nService } from '../../../../core/i18n/services/i18n';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { PercentDisplay } from '../../../../shared/components/percent-display/percent-display';
import {
  type AccountLookupItem,
  parseListAccountLookupResponse,
} from '../../../../shared/models/account-lookup';
import { AccountsLookup } from '../../../../shared/services/accounts-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { DeleteLoanDialog } from '../../components/delete-loan-dialog/delete-loan-dialog';
import { LoanFormDialog } from '../../components/loan-form-dialog/loan-form-dialog';
import { LoanKindsDialog } from '../../components/loan-kinds-dialog/loan-kinds-dialog';
import {
  type LoanKindResponse,
  type LoanResponse,
  type LoanStatus,
  parseListLoanKindsResponse,
  parseListLoansResponse,
} from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import {
  accountShortLabel,
  hasKnownStatus,
  loanKindLabel,
  loanStatusLabelKey,
  nextDueLoan,
  sumByCurrency,
} from '../../utils/loan-policy';

type StatusFilter = 'all' | LoanStatus;

const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'active', 'paused', 'paid_off'];

export interface LoanGroup {
  readonly kindId: string;
  readonly label: string;
  readonly loans: readonly LoanResponse[];
}

/** `/workspace/loans`, mock M1: loans grouped by kind, per-currency totals, loan dialogs. */
@Component({
  selector: 'app-loans-portfolio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DeleteLoanDialog,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    LoanFormDialog,
    LoanKindsDialog,
    MoneyDisplay,
    PercentDisplay,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './loans-portfolio.html',
  styleUrl: './loans-portfolio.css',
})
export class LoansPortfolio {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(DebtApi);
  private readonly accountsLookup = inject(AccountsLookup);
  private readonly i18n = inject(I18nService);

  protected readonly statusFilters = STATUS_FILTERS;
  protected readonly statusFilter = signal<StatusFilter>('all');
  protected readonly includeDeleted = signal(false);

  protected readonly formDialogOpen = signal(false);
  protected readonly editingLoan = signal<LoanResponse | null>(null);
  protected readonly deletingLoan = signal<LoanResponse | null>(null);
  protected readonly kindsDialogOpen = signal(false);

  protected readonly eviction = new FamilyEviction();

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canViewLoans() && !this.eviction.code()
      ? familyId
      : undefined;
  });

  private readonly loansResource = httpResource(
    () => (this.loadKey() ? this.api.loansRequest(this.includeDeleted()) : undefined),
    { parse: parseListLoansResponse },
  );

  /** Deleted kinds too: a loan on one still shows its kind and stays editable (`LN-05`). */
  private readonly kindsResource = httpResource(
    () => (this.loadKey() ? this.api.loanKindsRequest(true) : undefined),
    { parse: parseListLoanKindsResponse },
  );

  /**
   * Optional: names linked cards and feeds the register dialog's card picker (M9). Loaded only for
   * callers who may register loans; without it the picker is hidden and tags show no card number.
   */
  private readonly accountsResource = httpResource(
    () =>
      this.loadKey() && this.workspaceStore.canManageLoans()
        ? this.accountsLookup.listRequest(true)
        : undefined,
    { parse: parseListAccountLookupResponse },
  );
  protected readonly accounts = computed<readonly AccountLookupItem[] | null>(() =>
    this.accountsResource.hasValue() ? this.accountsResource.value().items : null,
  );

  protected readonly loans = computed<readonly LoanResponse[]>(() =>
    this.loansResource.hasValue() ? this.loansResource.value().items : [],
  );
  protected readonly kinds = computed<readonly LoanKindResponse[]>(() =>
    this.kindsResource.hasValue() ? this.kindsResource.value().items : [],
  );
  protected readonly loading = this.loansResource.isLoading;
  protected readonly errorMessage = this.eviction.errorMessage(this.loansResource.error);

  protected readonly canManage = this.workspaceStore.canManageLoans;
  protected readonly homeCurrency = computed(
    () => this.workspaceStore.activeWorkspace()?.family.home_currency ?? 'MDL',
  );

  protected readonly liveLoans = computed(() => this.loans().filter((l) => l.deleted_at === null));

  protected readonly hasLoans = computed(() => this.liveLoans().length > 0);

  /** Balances of every live loan; a paid-off loan adds `0`. Never converted across currencies. */
  protected readonly balanceTotals = computed(() =>
    sumByCurrency(this.liveLoans().map((loan) => loan.current_balance)),
  );
  protected readonly monthlyTotals = computed(() =>
    sumByCurrency(
      this.liveLoans()
        .filter((loan) => loan.status === 'active')
        .map((loan) => loan.monthly_payment),
    ),
  );
  protected readonly nextDue = computed(() => nextDueLoan(this.liveLoans()));

  /** Non-deleted loans per kind, for the kinds dialog. */
  protected readonly kindUsage = computed(() => {
    const usage = new Map<string, number>();
    for (const loan of this.liveLoans()) {
      usage.set(loan.loan_kind_id, (usage.get(loan.loan_kind_id) ?? 0) + 1);
    }
    return usage;
  });

  protected readonly groups = computed<readonly LoanGroup[]>(() => {
    const filter = this.statusFilter();
    const kindById = new Map(this.kinds().map((kind) => [kind.id, kind]));
    const t = (key: TranslationKey): string => this.i18n.t(key);
    const byKind = new Map<string, LoanResponse[]>();
    for (const loan of this.loans()) {
      // Deleted loans are listed only with the toggle on, whatever their status.
      if (loan.deleted_at === null && filter !== 'all' && loan.status !== filter) {
        continue;
      }
      const list = byKind.get(loan.loan_kind_id) ?? [];
      list.push(loan);
      byKind.set(loan.loan_kind_id, list);
    }
    return [...byKind.entries()]
      .map(([kindId, loans]) => {
        const kind = kindById.get(kindId);
        return {
          kindId,
          label: kind ? loanKindLabel(kind, t) : loans[0].loan_kind_name,
          loans,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  constructor() {
    this.eviction.watch(this.loansResource.error);
    effect(() => {
      this.loadKey();
      this.includeDeleted();
      untracked(() => this.closeDialogs());
    });
  }

  protected filterLabelKey(filter: StatusFilter): TranslationKey {
    return filter === 'all' ? 'debt.filterAll' : (`debt.status.${filter}` as const);
  }

  protected readonly statusLabelKey = loanStatusLabelKey;
  protected readonly hasKnownStatus = hasKnownStatus;

  /** Tag of a linked loan: "Card ·4410", or a plain "Linked card" when accounts are not loaded. */
  protected linkedTagLabel(loan: LoanResponse): string {
    const card = this.accounts()?.find((account) => account.id === loan.linked_account_id);
    return card
      ? this.i18n.t('debt.linkedTag', { card: accountShortLabel(card) })
      : this.i18n.t('debt.linkedTagPlain');
  }

  protected openRegisterDialog(): void {
    this.editingLoan.set(null);
    this.formDialogOpen.set(true);
  }

  protected openEditDialog(loan: LoanResponse): void {
    this.editingLoan.set(loan);
    this.formDialogOpen.set(true);
  }

  protected onLoanSaved(saved: LoanResponse): void {
    this.closeDialogs();
    const prev = this.loans();
    const items = prev.some((item) => item.id === saved.id)
      ? prev.map((item) => (item.id === saved.id ? saved : item))
      : [saved, ...prev];
    this.loansResource.set({ items });
  }

  protected onLoanDeleted(loanId: string): void {
    this.deletingLoan.set(null);
    if (this.includeDeleted()) {
      this.loansResource.reload();
      return;
    }
    this.loansResource.set({ items: this.loans().filter((item) => item.id !== loanId) });
  }

  protected onKindsChanged(): void {
    this.kindsResource.reload();
  }

  protected closeDialogs(): void {
    this.formDialogOpen.set(false);
    this.editingLoan.set(null);
    this.deletingLoan.set(null);
    this.kindsDialogOpen.set(false);
  }
}
