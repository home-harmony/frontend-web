import { httpResource, type HttpResourceRef } from '@angular/common/http';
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
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { knownWireValue } from '../../../../core/http/utils/response-schema';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { MoneyDisplay } from '../../../../shared/components/money-display/money-display';
import { FieldError } from '../../../../shared/directives/field-error';
import { RadioGroup } from '../../../../shared/directives/radio-group';
import { PercentDisplay } from '../../../../shared/components/percent-display/percent-display';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { showFieldError } from '../../../../shared/utils/form-field';
import {
  EXCLUDED_LOAN_STATUSES,
  EXTRA_BUDGET_SOURCES,
  type ExcludedLoan,
  type GenerateRepaymentPlanRequest,
  type LoanResponse,
  parseListLoansResponse,
  parseStoredRepaymentPlanResponse,
  type RepaymentStrategy,
  type StoredRepaymentPlanResponse,
} from '../../models/debt-dto';
import { DebtChart } from '../../components/debt-chart/debt-chart';
import { DebtApi } from '../../services/debt-api';
import { addDecimals, isDecimalGreater, isValidNonNegativeAmount } from '../../utils/loan-policy';
import {
  extraBudgetRequiredPairs,
  groupProjectionsByYear,
  missingExchangePairs,
  sortByPayoff,
} from '../../utils/plan-view';

interface PlanResult {
  readonly budget: string;
  readonly avalanche: StoredRepaymentPlanResponse;
  readonly snowball: StoredRepaymentPlanResponse;
  /** `YYYY-MM-DD HH:MM UTC` of the older of the two saves. */
  readonly savedOn: string;
  /** Why the saved plan no longer matches, or `null` when it is current (`LN-54`). */
  readonly staleReason: 'loans' | 'budgets' | null;
}

/**
 * Repayment planner, mocks M7 and M12 (`/workspace/loans/plan`). The page opens on the newest saved
 * plan of each strategy (`GET /loans/repayment-plan?strategy=`); Calculate generates and saves both
 * again (`LN-52..54`). Server amounts are shown unchanged; only year totals and differences are
 * summed, on `bigint` units.
 */
@Component({
  selector: 'app-repayment-planner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DebtChart,
    FamilyDeletedCard,
    FieldError,
    FormField,
    RadioGroup,
    HlmBadge,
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
  private readonly loansResource = httpResource(
    () => (this.loadKey() ? this.api.loansRequest(true) : undefined),
    { parse: parseListLoansResponse },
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

  protected readonly budgetMode = signal<'budget_tds' | 'request'>('budget_tds');
  protected readonly budgetModes = ['budget_tds', 'request'] as const;
  private hydratedSavedMode = false;

  private readonly model = signal({ budget: '' });
  protected readonly budgetForm = form(this.model, (p) => {
    validate(p.budget, ({ value }) => {
      if (this.budgetMode() === 'budget_tds' && value().trim() === '') {
        return undefined;
      }
      return isValidNonNegativeAmount(value()) ? undefined : { kind: 'amount' };
    });
  });

  private readonly avalancheResource = httpResource(
    () => (this.loadKey() ? this.api.storedPlanRequest('avalanche') : undefined),
    { parse: parseStoredRepaymentPlanResponse },
  );
  private readonly snowballResource = httpResource(
    () => (this.loadKey() ? this.api.storedPlanRequest('snowball') : undefined),
    { parse: parseStoredRepaymentPlanResponse },
  );

  /** A saved plan, or `undefined` while loading, or `null` when none is saved (`404 PLAN_NOT_FOUND`). */
  private storedValue(
    resource: HttpResourceRef<StoredRepaymentPlanResponse | undefined>,
  ): StoredRepaymentPlanResponse | null | undefined {
    const err = resource.error();
    if (err) {
      return err instanceof ApiHttpError && err.code === 'PLAN_NOT_FOUND' ? null : undefined;
    }
    return resource.hasValue() ? resource.value() : undefined;
  }

  /** Either saved plan failed to load for another reason than "none saved". */
  private readonly storedError = computed(() =>
    [this.avalancheResource.error(), this.snowballResource.error()].find(
      (err) => err && !(err instanceof ApiHttpError && err.code === 'PLAN_NOT_FOUND'),
    ),
  );
  private readonly storedErrorMessage = this.eviction.errorMessage(this.storedError);

  protected readonly loadingStored = computed(
    () => this.avalancheResource.isLoading() || this.snowballResource.isLoading(),
  );
  /** Both answered, at least one with "none saved". */
  protected readonly noStoredPlan = computed(() => {
    const [a, s] = [this.storedValue(this.avalancheResource), this.storedValue(this.snowballResource)];
    return a !== undefined && s !== undefined && (a === null || s === null);
  });

  protected readonly result = computed<PlanResult | null>(() => {
    const avalanche = this.storedValue(this.avalancheResource);
    const snowball = this.storedValue(this.snowballResource);
    if (!avalanche || !snowball) {
      return null;
    }
    const sameBudget =
      avalanche.extra_budget.amount === snowball.extra_budget.amount &&
      avalanche.extra_budget.currency === snowball.extra_budget.currency;
    const older =
      avalanche.generated_at <= snowball.generated_at ? avalanche.generated_at : snowball.generated_at;
    return {
      budget: avalanche.extra_budget.amount,
      avalanche,
      snowball,
      savedOn: utcMinute(older),
      staleReason:
        avalanche.is_stale || snowball.is_stale ? 'loans' : sameBudget ? null : 'budgets',
    };
  });

  /** Rates the plan converted with: "USD 17.6410 (2026-12-11)". */
  protected readonly ratesUsed = computed(() =>
    (this.result()?.avalanche.exchange_rates ?? [])
      .map((rate) => `${rate.quote_currency} ${rate.rate} (${rate.rate_date})`)
      .join(', '),
  );

  protected readonly calculating = signal(false);
  private readonly calculateError = signal<string | null>(null);
  protected readonly errorMessage = computed(
    () => this.calculateError() ?? this.storedErrorMessage(),
  );
  /** Set on `422 EXCHANGE_RATE_UNAVAILABLE`; may be empty if the server sent no pairs. */
  protected readonly missingPairs = signal<readonly string[] | null>(null);
  /** Set on `422 EXTRA_BUDGET_REQUIRED` when defaulting from Monthly Budget TDS fails. */
  protected readonly tdsRequiredPairs = signal<readonly string[] | null>(null);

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
    this.eviction.watch(this.storedError);
    effect(() => {
      this.loadKey();
      untracked(() => this.reset());
    });
    // A saved plan fills the mode & custom budget once, and opens its first year.
    effect(() => {
      const result = this.result();
      if (result && !this.hydratedSavedMode) {
        untracked(() => this.hydrateSavedMode(result));
      }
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

  protected budgetModeLabelKey(mode: 'budget_tds' | 'request'): TranslationKey {
    return `planner.budgetSource.${mode}` as const;
  }

  protected budgetSourceBadgeKey(
    source: StoredRepaymentPlanResponse['extra_budget_source'],
  ): TranslationKey {
    const known = knownWireValue(EXTRA_BUDGET_SOURCES, source);
    return known ? `planner.budgetSourceBadge.${known}` : 'common.unknownValue';
  }

  protected setBudgetMode(mode: 'budget_tds' | 'request'): void {
    this.budgetMode.set(mode);
    if (mode === 'budget_tds') {
      this.model.set({ budget: '' });
    }
  }

  protected onBudgetInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value.trim();
    if (value !== '' && this.budgetMode() !== 'request') {
      this.budgetMode.set('request');
    }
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

  /** The out-of-date banner's button: recalculate with the saved budget source. */
  protected recalculate(): void {
    const result = this.result();
    if (result) {
      const source = knownWireValue(EXTRA_BUDGET_SOURCES, result.avalanche.extra_budget_source);
      if (source === 'budget_active' || source === 'budget_draft') {
        this.budgetMode.set('budget_tds');
        this.model.set({ budget: '' });
      } else {
        this.budgetMode.set('request');
        this.model.set({ budget: result.budget });
      }
    }
    void this.calculate();
  }

  protected async calculate(event?: Event): Promise<void> {
    event?.preventDefault();
    this.budgetForm.budget().markAsTouched();
    if (this.budgetForm().invalid() || this.calculating()) {
      return;
    }
    const familyId = this.workspaceStore.activeFamilyId();
    const switchVersion = this.workspaceStore.switchVersion();
    const requestFor = this.buildPlanRequestBuilder();
    this.startCalculation();
    const [avalanche, snowball] = await Promise.allSettled([
      this.api.generatePlan(requestFor('avalanche')),
      this.api.generatePlan(requestFor('snowball')),
    ]);
    this.calculating.set(false);
    if (switchVersion !== this.workspaceStore.switchVersion()) {
      return;
    }
    this.handleCalculationOutcome(avalanche, snowball, familyId);
  }

  private hydrateSavedMode(result: PlanResult): void {
    this.hydratedSavedMode = true;
    const source = knownWireValue(EXTRA_BUDGET_SOURCES, result.avalanche.extra_budget_source);
    if ((source === 'budget_active' || source === 'budget_draft') && this.model().budget === '') {
      this.budgetMode.set('budget_tds');
    } else {
      this.budgetMode.set('request');
      if (this.model().budget === '') {
        this.model.set({ budget: result.budget });
      }
    }
    this.openFirstYear(result.avalanche);
  }

  private buildPlanRequestBuilder(): (strategy: RepaymentStrategy) => GenerateRepaymentPlanRequest {
    const trimmed = this.model().budget.trim();
    const useTds = this.budgetMode() === 'budget_tds' && trimmed === '';
    const extraBudget = useTds ? undefined : { amount: trimmed, currency: this.homeCurrency() };
    return (strategy) => (extraBudget ? { strategy, extra_budget: extraBudget } : { strategy });
  }

  private startCalculation(): void {
    this.calculating.set(true);
    this.calculateError.set(null);
    this.missingPairs.set(null);
    this.tdsRequiredPairs.set(null);
  }

  private handleCalculationOutcome(
    avalanche: PromiseSettledResult<StoredRepaymentPlanResponse>,
    snowball: PromiseSettledResult<StoredRepaymentPlanResponse>,
    familyId: string | null,
  ): void {
    if (avalanche.status === 'fulfilled' && snowball.status === 'fulfilled') {
      this.avalancheResource.set(avalanche.value);
      this.snowballResource.set(snowball.value);
      this.openFirstYear(avalanche.value);
      return;
    }
    const failed = avalanche.status === 'rejected' ? avalanche : snowball;
    this.showCalculateError(failed.status === 'rejected' ? failed.reason : null, familyId);
  }

  /** One strategy may have been saved before the other failed: show what is saved now. */
  private showCalculateError(err: unknown, familyId: string | null): void {
    if (this.eviction.handle(err, familyId)) {
      return;
    }
    this.avalancheResource.reload();
    this.snowballResource.reload();
    const tdsPairs = extraBudgetRequiredPairs(err);
    const fxPairs = missingExchangePairs(err);
    if (tdsPairs) {
      this.tdsRequiredPairs.set(tdsPairs);
    } else if (fxPairs) {
      this.missingPairs.set(fxPairs);
    } else {
      this.calculateError.set(this.eviction.localize(err));
    }
  }

  protected recoverToRemaining(): void {
    this.eviction.recover();
  }

  private excludedStatusKey(status: ExcludedLoan['status']): TranslationKey {
    const known = knownWireValue(EXCLUDED_LOAN_STATUSES, status);
    if (known === null) {
      return 'common.unknownValue';
    }
    return known === 'deleted' ? 'planner.excludedDeleted' : (`debt.status.${known}` as const);
  }

  private openFirstYear(plan: StoredRepaymentPlanResponse): void {
    const first = groupProjectionsByYear(plan.projections)[0]?.year;
    this.openYears.set(new Set(first ? [first] : []));
  }

  /** Another family: its saved plans load afresh, with its own budget. */
  private reset(): void {
    this.hydratedSavedMode = false;
    this.budgetMode.set('budget_tds');
    this.model.set({ budget: '' });
    this.calculateError.set(null);
    this.missingPairs.set(null);
    this.tdsRequiredPairs.set(null);
    this.openYears.set(new Set());
  }
}

/** `2026-12-11T09:14:03.123Z` → `2026-12-11 09:14 UTC`. */
function utcMinute(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
