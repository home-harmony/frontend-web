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
import { knownWireValue } from '../../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CursorPagination } from '../../../../shared/components/cursor-pagination/cursor-pagination';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { PercentDisplay } from '../../../../shared/components/percent-display/percent-display';
import {
  type AccountLookupItem,
  parseListAccountLookupResponse,
} from '../../../../shared/models/account-lookup';
import {
  parseListRecurringLookupResponse,
  RECURRING_LOOKUP_FREQUENCIES,
  type RecurringLookupItem,
} from '../../../../shared/models/recurring-lookup';
import { AccountsLookup } from '../../../../shared/services/accounts-lookup';
import { RecurringLookup } from '../../../../shared/services/recurring-lookup';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { DeleteLoanDialog } from '../../components/delete-loan-dialog/delete-loan-dialog';
import { LinkCardDialog } from '../../components/link-card-dialog/link-card-dialog';
import { LoanFormDialog } from '../../components/loan-form-dialog/loan-form-dialog';
import { RecordPaymentDialog } from '../../components/record-payment-dialog/record-payment-dialog';
import { ReversePaymentDialog } from '../../components/reverse-payment-dialog/reverse-payment-dialog';
import { UnlinkCardDialog } from '../../components/unlink-card-dialog/unlink-card-dialog';
import {
  type LoanKindResponse,
  type LoanPaymentPage,
  type LoanPaymentResponse,
  type LoanResponse,
  LEDGER_STATUSES,
  parseListLoanKindsResponse,
  parseListLoansResponse,
  parseLoanDetailResponse,
  parseLoanPaymentPage,
} from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import {
  accountShortLabel,
  hasKnownStatus,
  hasRecordingRights,
  isLinkableKind,
  linkableCards,
  loanKindLabel,
  loanStatusLabelKey,
  payerAccountsFor,
  paymentPurposeLabelKey,
} from '../../utils/loan-policy';

/** Badge shown in the history's ledger column; `unknown`: a status this client does not know yet (rules §6). */
export type PaymentBadge = 'pending' | 'ledgerized' | 'failed' | 'reversed' | 'unknown';

/** `/workspace/loans/:loanId`, mock M4: loan facts, suggested payment, payment history. */
@Component({
  selector: 'app-loan-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CursorPagination,
    DeleteLoanDialog,
    FamilyDeletedCard,
    HlmBadge,
    HlmButton,
    HlmCardImports,
    HlmTableImports,
    LinkCardDialog,
    LoanFormDialog,
    MoneyDisplay,
    PercentDisplay,
    RecordPaymentDialog,
    ReversePaymentDialog,
    RouterLink,
    TranslatePipe,
    UnlinkCardDialog,
  ],
  templateUrl: './loan-detail.html',
  styleUrl: './loan-detail.css',
})
export class LoanDetail {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(DebtApi);
  private readonly accountsLookup = inject(AccountsLookup);
  private readonly recurringLookup = inject(RecurringLookup);
  private readonly i18n = inject(I18nService);

  private readonly paramMap = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  /** A workspace switch leaves the detail page, so loads are tied to the version it opened with. */
  private readonly openedAtSwitchVersion = this.workspaceStore.switchVersion();

  protected readonly eviction = new FamilyEviction();
  protected readonly loanId = computed(() => this.paramMap().get('loanId') ?? '');

  private readonly loadKey = computed(() => {
    const loanId = this.loanId();
    const canLoad =
      this.workspaceStore.activeFamilyId() !== null &&
      this.workspaceStore.canViewLoans() &&
      this.workspaceStore.switchVersion() === this.openedAtSwitchVersion &&
      !this.eviction.code();
    return canLoad && loanId ? loanId : undefined;
  });

  private readonly loanResource = httpResource(
    () => {
      const loanId = this.loadKey();
      return loanId ? this.api.loanRequest(loanId) : undefined;
    },
    { parse: parseLoanDetailResponse },
  );

  private readonly firstPageResource = httpResource(
    () => {
      const loanId = this.loadKey();
      return loanId ? this.api.paymentsRequest(loanId) : undefined;
    },
    { parse: parseLoanPaymentPage },
  );

  private readonly kindsResource = httpResource(
    () => (this.loadKey() ? this.api.loanKindsRequest(true) : undefined),
    { parse: parseListLoanKindsResponse },
  );

  /**
   * Optional: names the payer accounts and decides who may pay or reverse. A caller who cannot list
   * accounts still sees the loan, just without payment actions.
   */
  private readonly accountsResource = httpResource(
    () => (this.loadKey() ? this.accountsLookup.listRequest(true) : undefined),
    { parse: parseListAccountLookupResponse },
  );

  /**
   * Loaded only for managers: tells which cards other loans use, so the link dialog offers only free
   * ones (`LN-22`). The server re-checks (`409 ACCOUNT_ALREADY_LINKED`).
   */
  private readonly loansResource = httpResource(
    () => (this.loadKey() && this.workspaceStore.canManageLoans() ? this.api.loansRequest() : undefined),
    { parse: parseListLoansResponse },
  );

  private readonly linkedInsuranceResource = httpResource(
    () => {
      const loanId = this.loadKey();
      return loanId && this.workspaceStore.canViewRecurring()
        ? this.recurringLookup.listForLoanRequest(loanId)
        : undefined;
    },
    { parse: parseListRecurringLookupResponse },
  );

  /** First page plus the pages appended by "Load more"; resets with the first page. */
  private readonly pages = linkedSignal<LoanPaymentPage | undefined, LoanPaymentPage>({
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

  /** `404 LOAN_NOT_FOUND` / `410 LOAN_DELETED` replace the page with a card; no history is shown. */
  protected readonly unavailableCode = computed(() => {
    const err = this.loanResource.error();
    return err instanceof ApiHttpError &&
      (err.code === 'LOAN_NOT_FOUND' || err.code === 'LOAN_DELETED')
      ? err.code
      : null;
  });
  private readonly loadError = computed(
    () => this.loanResource.error() ?? this.firstPageResource.error(),
  );
  private readonly loadErrorMessage = this.eviction.errorMessage(this.loadError);
  protected readonly errorMessage = computed(() =>
    this.unavailableCode() ? null : (this.loadMoreError() ?? this.loadErrorMessage()),
  );

  protected readonly loan = computed(() =>
    this.loanResource.hasValue() && !this.loanResource.error() ? this.loanResource.value() : null,
  );
  protected readonly loading = this.loanResource.isLoading;
  protected readonly payments = computed(() => this.pages().items);
  protected readonly hasMorePayments = computed(() => this.pages().has_more);
  protected readonly kinds = computed<readonly LoanKindResponse[]>(() =>
    this.kindsResource.hasValue() ? this.kindsResource.value().items : [],
  );
  private readonly accounts = computed<readonly AccountLookupItem[]>(() =>
    this.accountsResource.hasValue() ? this.accountsResource.value().items : [],
  );
  /** For the edit dialog's linked-card name; `null` while accounts are not loaded. */
  protected readonly accountsOrNull = computed(() =>
    this.accountsResource.hasValue() ? this.accounts() : null,
  );
  private readonly accountById = computed(
    () => new Map(this.accounts().map((account) => [account.id, account])),
  );

  protected readonly kindLabel = computed(() => {
    const loan = this.loan();
    if (!loan) {
      return '';
    }
    const kind = this.kinds().find((item) => item.id === loan.loan_kind_id);
    return kind ? loanKindLabel(kind, (key) => this.i18n.t(key)) : loan.loan_kind_name;
  });

  protected readonly canManage = this.workspaceStore.canManageLoans;

  protected readonly linkedInsurance = computed<readonly RecurringLookupItem[]>(() =>
    this.linkedInsuranceResource.hasValue() ? this.linkedInsuranceResource.value().items : [],
  );

  protected readonly showPaidOffInsurancePrompt = computed(() => {
    const loan = this.loan();
    return loan !== null && loan.status === 'paid_off' && loan.linked_insurance_count > 0;
  });

  // ─── Card linking (ADR-0014 revision, mocks M8/M10) ──────────────────────────

  /** The loan follows a credit card's balance (`LN-25`). */
  protected readonly isLinked = computed(() => (this.loan()?.linked_account_id ?? null) !== null);

  protected readonly linkedCardLabel = computed(() => {
    const id = this.loan()?.linked_account_id ?? null;
    return id === null ? '' : this.accountLabel(id);
  });

  /** Cards this loan may link to: free active credit cards in its currency. */
  protected readonly linkCandidates = computed(() => {
    const loan = this.loan();
    const others = this.loansResource.hasValue() ? this.loansResource.value().items : [];
    return loan ? linkableCards(this.accounts(), others, loan.principal.currency, loan.id) : [];
  });

  /**
   * "Link card" needs an active, unlinked loan of the system `credit_card` kind (`LN-22`) and a
   * manager who can list accounts.
   */
  protected readonly canLinkCard = computed(() => {
    const loan = this.loan();
    if (!loan || !this.canManage() || this.isLinked() || loan.status !== 'active') {
      return false;
    }
    const kind = this.kinds().find((item) => item.id === loan.loan_kind_id);
    return isLinkableKind(kind) && this.accountsResource.hasValue() && this.loansResource.hasValue();
  });

  /**
   * Went into a card the loan is not linked to now (unlinked, or linked to another card since):
   * the server refuses to reverse it (`LN-27`, `loan.rs` compares with the current card).
   */
  private intoFormerCard(payment: LoanPaymentResponse): boolean {
    const card = payment.destination_account_id;
    return card !== null && card !== (this.loan()?.linked_account_id ?? null);
  }

  /** An unlinked loan with payments that went into a card was linked before (`LN-27`). */
  protected readonly wasLinked = computed(
    () => !this.isLinked() && this.payments().some((payment) => this.intoFormerCard(payment)),
  );

  /** Non-reversed payments into the current card, when the whole history is loaded (unlink dialog). */
  protected readonly linkedPaymentCount = computed(() => {
    const card = this.loan()?.linked_account_id ?? null;
    return this.hasMorePayments() || card === null
      ? null
      : this.payments().filter(
          (payment) => payment.destination_account_id === card && payment.reversed_at === null,
        ).length;
  });

  /** Accounts the caller may pay this loan from (UI-2); never the linked card itself (`LN-26`). */
  protected readonly payerAccounts = computed(() => {
    const loan = this.loan();
    return loan
      ? payerAccountsFor(
          this.accounts(),
          loan.principal.currency,
          this.workspaceStore.activeMemberId(),
          this.workspaceStore.canRecordAnyTransaction(),
          this.workspaceStore.canRecordOwnTransactions(),
        ).filter((account) => account.id !== loan.linked_account_id)
      : [];
  });

  /** Payments are refused on a paused or paid-off loan (`409 LOAN_NOT_ACTIVE`). */
  protected readonly canRecordPayment = computed(
    () => this.loan()?.status === 'active' && this.payerAccounts().length > 0,
  );

  /**
   * The latest payment went into a card the loan is no longer linked to: it cannot be reversed
   * (`409 LINKED_PAYMENT_NOT_REVERSIBLE`, `LN-27`).
   */
  protected readonly lockedByUnlinkId = computed(() => {
    const latest = this.payments().find((payment) => payment.reversed_at === null);
    return latest && this.intoFormerCard(latest) ? latest.id : null;
  });

  /**
   * Only the newest non-reversed payment can be reversed (`409 PAYMENT_NOT_LATEST`), by someone with
   * recording rights on its account, even if that account was deleted since (api-design §2.5).
   * If every loaded payment is reversed, the button appears once "Load more" reaches the newest one.
   */
  protected readonly reversibleId = computed(() => {
    const latest = this.payments().find((payment) => payment.reversed_at === null);
    if (!latest || latest.id === this.lockedByUnlinkId()) {
      return null;
    }
    const account = this.accountById().get(latest.source_account_id);
    const allowed =
      account !== undefined &&
      hasRecordingRights(
        account,
        this.workspaceStore.activeMemberId(),
        this.workspaceStore.canRecordAnyTransaction(),
        this.workspaceStore.canRecordOwnTransactions(),
      );
    return allowed ? latest.id : null;
  });

  /**
   * Lower bound of the `LN-50` window: the newest payment that still counts. When it is not loaded
   * yet (every loaded payment is reversed and more pages exist), the newest loaded date is used: it
   * can only be later than the real bound, so the server never rejects a date the picker allows.
   */
  protected readonly latestPaidDate = computed(() => {
    const payments = this.payments();
    const latest = payments.find((payment) => payment.reversed_at === null);
    if (latest) {
      return latest.paid_date;
    }
    return this.hasMorePayments() ? (payments[0]?.paid_date ?? null) : null;
  });

  protected readonly recordDialogOpen = signal(false);
  protected readonly editDialogOpen = signal(false);
  protected readonly deleteDialogOpen = signal(false);
  protected readonly reversingPayment = signal<LoanPaymentResponse | null>(null);
  protected readonly linkDialogOpen = signal(false);
  protected readonly unlinkDialogOpen = signal(false);
  private recordStale = false;
  private linkStale = false;

  constructor() {
    this.eviction.watch(this.loadError);
    effect(() => {
      const switched = this.workspaceStore.switchVersion() !== this.openedAtSwitchVersion;
      if (switched && !this.eviction.code()) {
        untracked(() => void this.router.navigate(['/workspace/loans']));
      }
    });
  }

  protected readonly statusLabelKey = loanStatusLabelKey;
  protected readonly hasKnownStatus = hasKnownStatus;

  protected badgeFor(payment: LoanPaymentResponse): PaymentBadge {
    const ledgerStatus = knownWireValue(LEDGER_STATUSES, payment.ledger_status) ?? 'unknown';
    // A failed reversal step stays visible as "failed" (`LN-51`).
    return payment.reversed_at !== null && ledgerStatus !== 'failed' ? 'reversed' : ledgerStatus;
  }

  protected badgeLabelKey(badge: PaymentBadge): TranslationKey {
    return badge === 'unknown' ? 'common.unknownValue' : (`loanDetail.ledger.${badge}` as const);
  }

  protected purposeLabelKey(payment: LoanPaymentResponse): TranslationKey {
    return paymentPurposeLabelKey(payment.purpose);
  }

  protected recurringFrequencyLabelKey(frequency: RecurringLookupItem['frequency']): TranslationKey {
    const known = knownWireValue(RECURRING_LOOKUP_FREQUENCIES, frequency);
    return known ? (`recurring.frequency.${known}` as const) : 'common.unknownValue';
  }

  protected accountLabel(accountId: string): string {
    const account = this.accountById().get(accountId);
    return account ? accountShortLabel(account) : this.i18n.t('loanDetail.unknownAccount');
  }

  /** "MAIB Debit ·4821", or "MAIB Debit ·4821 → Visa Gold ·4410" for a payment into a card. */
  protected paidFromLabel(payment: LoanPaymentResponse): string {
    const from = this.accountLabel(payment.source_account_id);
    return payment.destination_account_id === null
      ? from
      : `${from} → ${this.accountLabel(payment.destination_account_id)}`;
  }

  /** Link or unlink answers the loan without the suggestion: show it, then reload the rest. */
  protected onLinkChanged(updated: LoanResponse): void {
    const current = this.loan();
    this.linkDialogOpen.set(false);
    this.unlinkDialogOpen.set(false);
    if (current) {
      this.loanResource.set({ ...current, ...updated });
    }
    this.reloadHistory();
    this.loansResource.reload();
  }

  /** The loan changed under a link dialog; reload once it closes. */
  protected onLinkStale(): void {
    this.linkStale = true;
  }

  protected closeLinkDialogs(): void {
    this.linkDialogOpen.set(false);
    this.unlinkDialogOpen.set(false);
    if (this.linkStale) {
      this.linkStale = false;
      this.reloadHistory();
      this.loansResource.reload();
      this.accountsResource.reload();
    }
  }

  protected onLoanUpdated(updated: LoanResponse): void {
    const current = this.loan();
    this.editDialogOpen.set(false);
    if (current) {
      // The edit answers a plain `LoanResponse`; the suggestion depends on it, so reload it.
      this.loanResource.set({ ...current, ...updated });
      this.loanResource.reload();
    }
  }

  protected onLoanDeleted(): void {
    this.deleteDialogOpen.set(false);
    void this.router.navigate(['/workspace/loans']);
  }

  /** A recorded or reversed payment moves the balance and schedule: reload both lists. */
  protected onPaymentsChanged(): void {
    this.recordDialogOpen.set(false);
    this.reversingPayment.set(null);
    this.reloadHistory();
  }

  protected reloadHistory(): void {
    this.loanResource.reload();
    this.firstPageResource.reload();
  }

  /**
   * The record dialog was refused because the loan or the payer changed under it (paused, deleted,
   * account deleted). Reloading now would re-run its pre-fill, so reload once it closes.
   */
  protected onRecordStale(): void {
    this.recordStale = true;
  }

  protected closeRecordDialog(): void {
    this.recordDialogOpen.set(false);
    if (this.recordStale) {
      this.recordStale = false;
      this.reloadHistory();
      this.accountsResource.reload();
    }
  }

  protected async loadMorePayments(): Promise<void> {
    const cursor = this.pages().next_cursor;
    const loanId = this.loadKey();
    if (!cursor || !loanId || this.loadingMore()) {
      return;
    }
    this.loadingMore.set(true);
    try {
      const page = await this.api.listPayments(loanId, cursor);
      if (this.loadKey() === loanId) {
        this.pages.update((prev) => ({ ...page, items: [...prev.items, ...page.items] }));
      }
    } catch (err: unknown) {
      if (this.loadKey() === loanId) {
        this.loadMoreError.set(this.eviction.localize(err));
      }
    }
    if (this.loadKey() === loanId) {
      this.loadingMore.set(false);
    }
  }

  protected recoverToRemaining(): void {
    void this.router.navigate(['/workspace/loans']);
  }
}
