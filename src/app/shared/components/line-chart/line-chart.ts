import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  buildLineChartGeometry,
  type ChartBox,
  type LineChartPoint,
} from '../../utils/chart-geometry';

const BOX: ChartBox = { width: 640, height: 210, padX: 48, padY: 26 };

/**
 * Hand-written SVG line chart for a short money series (rules §5: no chart library for simple
 * series). Negative points are highlighted; a point can be selected by click or Enter.
 */
@Component({
  selector: 'app-line-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './line-chart.html',
  styleUrl: './line-chart.css',
})
export class LineChart {
  readonly points = input.required<readonly LineChartPoint[]>();
  readonly selectedId = input<string | null>(null);
  readonly label = input('');
  readonly pointSelected = output<string>();

  protected readonly box = BOX;
  protected readonly geometry = computed(() => buildLineChartGeometry(this.points(), BOX));
}
