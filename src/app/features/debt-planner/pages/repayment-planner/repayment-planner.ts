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
import { form, FormField, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { PercentDisplay } from '../../../../shared/components/percent-display/percent-display';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { showFieldError } from '../../../../shared/utils/form-field';
import type {
  ExcludedLoanStatus,
  ListLoansResponse,
  LoanResponse,
  RepaymentPlanResponse,
  RepaymentStrategy,
} from '../../models/debt-dto';
import { DebtApi } from '../../services/debt-api';
import { addDecimals, isDecimalGreater, isValidNonNegativeAmount } from '../../utils/loan-policy';
import { groupProjectionsByYear, missingExchangePairs, sortByPayoff } from '../../utils/plan-view';

interface PlanResult {
  readonly budget: string;
  readonly avalanche: RepaymentPlanResponse;
  readonly snowball: RepaymentPlanResponse;
}

/**
 * Repayment planner, mock M7 (`/workspace/loans/plan`). One `POST /loans/repayment-plan/generate`
 * per strategy; nothing is stored (Sprint 5 adds stored plans). Server amounts are shown unchanged;
 * only year totals and differences are summed, on `bigint` units.
 */
@Component({
  selector: 'app-repayment-planner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FamilyDeletedCard,
    FormField,
    HlmButton,
    HlmCardImports,
    HlmInput,
    HlmTableImports,
    MoneyDisplay,
    PercentDisplay,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './repayment-planner.html',
  styleUrl: './repayment-planner.css',
})
export class RepaymentPlanner {
  protected readonly workspaceStore = inject(WorkspaceStore);
  private readonly api = inject(DebtApi);

  protected readonly showError = showFieldError;
  protected readonly eviction = new FamilyEviction();

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && this.workspaceStore.canViewLoans() && !this.eviction.code()
      ? familyId
      : undefined;
  });

  /** Deleted loans too, so an excluded deleted loan still has a name. */
  private readonly loansResource = httpResource<ListLoansResponse>(() =>
    this.loadKey() ? this.api.loansRequest(true) : undefined,
  );
  private readonly loansById = computed(
    () =>
      new Map<string, LoanResponse>(
        this.loansResource.hasValue()
          ? this.loansResource.value().items.map((loan) => [loan.id, loan])
          : [],
      ),
  );

  protected readonly homeCurrency = computed(
    () => this.workspaceStore.activeWorkspace()?.family.home_currency ?? 'MDL',
  );

  private readonly model = signal({ budget: '' });
  protected readonly budgetForm = form(this.model, (p) => {
    validate(p.budget, ({ value }) =>
      isValidNonNegativeAmount(value()) ? undefined : { kind: 'amount' },
    );
  });

  protected readonly calculating = signal(false);
  protected readonly result = signal<PlanResult | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  /** Set on `422 EXCHANGE_RATE_UNAVAILABLE`; may be empty if the server sent no pairs. */
  protected readonly missingPairs = signal<readonly string[] | null>(null);

  protected readonly strategy = signal<RepaymentStrategy>('avalanche');
  protected readonly openYears = signal<ReadonlySet<string>>(new Set());

  protected readonly strategies: readonly RepaymentStrategy[] = ['avalanche', 'snowball'];

  /** Both responses carry the same baseline; the Avalanche one is shown. */
  protected readonly summaryRows = computed(() => {
    const result = this.result();
    if (!result) {
      return null;
    }
    const { avalanche, snowball } = result;
    const avalancheCheaper = !isDecimalGreater(
      avalanche.summary.total_interest.amount,
      snowball.summary.total_interest.amount,
    );
    const difference = avalancheCheaper
      ? addDecimals(snowball.summary.total_interest.amount, avalanche.summary.total_interest.amount, -1)
      : addDecimals(avalanche.summary.total_interest.amount, snowball.summary.total_interest.amount, -1);
    return {
      baseline: avalanche.baseline,
      avalanche,
      snowball,
      avalancheCheaper,
      difference,
      tie: !isDecimalGreater(difference, '0'),
      currency: avalanche.plan_currency,
    };
  });

  protected readonly plan = computed(() => {
    const result = this.result();
    return result ? result[this.strategy()] : null;
  });

  protected readonly payoffRows = computed(() => {
    const plan = this.plan();
    if (!plan) {
      return [];
    }
    const loans = this.loansById();
    return sortByPayoff(plan.loan_summaries).map((summary) => ({
      summary,
      loan: loans.get(summary.loan_id) ?? null,
    }));
  });

  protected readonly years = computed(() => {
    const plan = this.plan();
    return plan ? groupProjectionsByYear(plan.projections) : [];
  });

  protected readonly excluded = computed(() => {
    const plan = this.plan();
    if (!plan) {
      return [];
    }
    const loans = this.loansById();
    return plan.excluded_loans.map((item) => ({
      id: item.loan_id,
      name: loans.get(item.loan_id)?.name ?? null,
      statusKey: this.excludedStatusKey(item.status),
    }));
  });

  constructor() {
    this.eviction.watch(this.loansResource.error);
    effect(() => {
      this.loadKey();
      untracked(() => this.reset());
    });
  }

  protected loanName(loanId: string): string {
    return this.loansById().get(loanId)?.name ?? '—';
  }

  protected paidOffNames(loanIds: readonly string[]): string {
    return loanIds.map((id) => this.loanName(id)).join(', ');
  }

  protected strategyLabelKey(strategy: RepaymentStrategy): TranslationKey {
    return `planner.strategy.${strategy}` as const;
  }

  /** Arrow keys move between the strategy radios (one tab stop for the group). */
  protected onStrategyKeydown(event: KeyboardEvent): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    const index = this.strategies.indexOf(this.strategy());
    const next = this.strategies[(index + step + this.strategies.length) % this.strategies.length];
    this.strategy.set(next);
    const group = (event.currentTarget as HTMLElement).closest('[role="radiogroup"]');
    group?.querySelector<HTMLElement>(`[data-strategy="${next}"]`)?.focus();
  }

  protected toggleYear(year: string): void {
    this.openYears.update((open) => {
      const next = new Set(open);
      if (!next.delete(year)) {
        next.add(year);
      }
      return next;
    });
  }

  protected async calculate(event: Event): Promise<void> {
    event.preventDefault();
    this.budgetForm.budget().markAsTouched();
    if (this.budgetForm().invalid() || this.calculating()) {
      return;
    }
    const familyId = this.workspaceStore.activeFamilyId();
    // Any switch while the request runs (even A → B → A) makes its answer stale.
    const switchVersion = this.workspaceStore.switchVersion();
    const stale = (): boolean => switchVersion !== this.workspaceStore.switchVersion();
    const extraBudget = { amount: this.model().budget.trim(), currency: this.homeCurrency() };
    this.calculating.set(true);
    this.errorMessage.set(null);
    this.missingPairs.set(null);
    try {
      const [avalanche, snowball] = await Promise.all([
        this.api.generatePlan({ strategy: 'avalanche', extra_budget: extraBudget }),
        this.api.generatePlan({ strategy: 'snowball', extra_budget: extraBudget }),
      ]);
      if (stale()) {
        return;
      }
      this.result.set({ budget: extraBudget.amount, avalanche, snowball });
      const first = groupProjectionsByYear(avalanche.projections)[0]?.year;
      this.openYears.set(new Set(first ? [first] : []));
    } catch (err: unknown) {
      if (stale() || this.eviction.handle(err, familyId)) {
        return;
      }
      this.result.set(null);
      const pairs = missingExchangePairs(err);
      if (pairs) {
        this.missingPairs.set(pairs);
      } else {
        this.errorMessage.set(this.eviction.localize(err));
      }
    } finally {
      this.calculating.set(false);
    }
  }

  protected recoverToRemaining(): void {
    this.eviction.recover();
  }

  private excludedStatusKey(status: ExcludedLoanStatus): TranslationKey {
    return status === 'deleted' ? 'planner.excludedDeleted' : (`debt.status.${status}` as const);
  }

  private reset(): void {
    this.result.set(null);
    this.errorMessage.set(null);
    this.missingPairs.set(null);
    this.openYears.set(new Set());
  }
}
