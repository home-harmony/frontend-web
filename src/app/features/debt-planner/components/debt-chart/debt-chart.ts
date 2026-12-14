import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { RepaymentPlanResponse, RepaymentStrategy } from '../../models/debt-dto';
import { buildDebtChart, type ChartSeries } from '../../utils/debt-chart-geometry';

const DEFAULT_WIDTH = 720;
const HEIGHT = 280;

/**
 * "Total debt over time", mock M12 (`S5-P0-6` A): a hand-written SVG line per strategy, a marker
 * where paying as today ends, a crosshair readout on hover and on the arrow keys. Numbers are only
 * positioned here; every value shown is a server amount, and the year table keeps them all.
 */
@Component({
  selector: 'app-debt-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  templateUrl: './debt-chart.html',
  styleUrl: './debt-chart.css',
})
export class DebtChart {
  readonly avalanche = input.required<RepaymentPlanResponse>();
  readonly snowball = input.required<RepaymentPlanResponse>();

  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly height = HEIGHT;
  protected readonly width = signal(DEFAULT_WIDTH);
  /** Month (`t`, 0 = today) under the crosshair, or `null`. */
  protected readonly activeT = signal<number | null>(null);

  protected readonly chart = computed(() =>
    buildDebtChart(
      [this.series('avalanche', this.avalanche()), this.series('snowball', this.snowball())],
      this.avalanche().baseline,
      { width: this.width(), height: HEIGHT },
      (value) => this.compact(value),
    ),
  );

  protected readonly currency = computed(() => this.avalanche().plan_currency);

  protected readonly ariaLabel = computed(() => {
    const [a, s] = [this.avalanche(), this.snowball()];
    const notWithin = this.i18n.t('planner.notWithin50');
    return this.i18n.t('planner.chartAria', {
      avalanche: a.summary.payoff_month ?? notWithin,
      snowball: s.summary.payoff_month ?? notWithin,
      baseline: a.baseline.payoff_month ?? notWithin,
    });
  });

  /** The crosshair readout: the month and every series' value there. */
  protected readonly readout = computed(() => {
    const t = this.activeT();
    const chart = this.chart();
    if (t === null) {
      return null;
    }
    const x = chart.x(t);
    const rows = chart.series.map((s) => ({
      key: s.key,
      value: s.valueAt(t),
      y: chart.y(Number(s.valueAt(t))),
    }));
    const boxWidth = 176;
    const flip = x + 12 + boxWidth > chart.plotRight;
    return {
      x,
      month: chart.monthLabel(t),
      rows,
      boxX: flip ? x - 12 - boxWidth : x + 12,
      boxWidth,
    };
  });

  protected readonly liveText = computed(() => {
    const r = this.readout();
    if (!r) {
      return '';
    }
    return this.i18n.t('planner.chartReadout', {
      month: r.month,
      avalanche: r.rows[0].value,
      snowball: r.rows[1].value,
      currency: this.currency(),
    });
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.host.nativeElement;
      const measure = (): void => {
        const w = Math.round(el.clientWidth);
        if (w > 0) {
          this.width.set(Math.max(320, w));
        }
      };
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        destroyRef.onDestroy(() => observer.disconnect());
      }
    });
  }

  protected strategyKey(
    key: RepaymentStrategy,
  ): 'planner.strategy.avalanche' | 'planner.strategy.snowball' {
    return `planner.strategy.${key}`;
  }

  protected onPointerMove(event: PointerEvent): void {
    const svg = event.currentTarget;
    if (!(svg instanceof SVGGraphicsElement)) {
      return;
    }
    const box = svg.getBoundingClientRect();
    const scale = box.width > 0 ? this.width() / box.width : 1;
    this.activeT.set(this.chart().nearestT((event.clientX - box.left) * scale));
  }

  protected clear(): void {
    this.activeT.set(null);
  }

  /** Arrow keys step one month, Page keys one year, Home/End jump; Escape hides the readout. */
  protected onKeydown(event: KeyboardEvent): void {
    const last = this.chart().lastT;
    const current = this.activeT();
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      PageUp: -12,
      PageDown: 12,
    };
    let next: number | null;
    if (event.key in steps) {
      next = current === null ? 0 : current + steps[event.key];
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = last;
    } else if (event.key === 'Escape') {
      next = null;
    } else {
      return;
    }
    event.preventDefault();
    this.activeT.set(next === null ? null : Math.min(last, Math.max(0, next)));
  }

  private series(key: RepaymentStrategy, plan: RepaymentPlanResponse): ChartSeries {
    return {
      key,
      endText: this.i18n.t('planner.chartEndLabel', {
        strategy: this.i18n.t(this.strategyKey(key)),
        month: plan.summary.payoff_month ?? '',
      }),
      projections: plan.projections,
      payoffMonth: plan.summary.payoff_month,
    };
  }

  private compact(value: number): string {
    return new Intl.NumberFormat(this.i18n.locale(), {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  }
}
