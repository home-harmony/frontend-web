import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18nService } from '../../../core/i18n/services/i18n';
import { formatPercentString } from '../../utils/decimal-format';

/** Renders a backend percent string (e.g. a loan's `annual_interest_rate_percent`) without float math. */
@Component({
  selector: 'app-percent-display',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="fl-tabular" data-testid="percent-display">{{ formatted() }}</span>`,
})
export class PercentDisplay {
  private readonly i18n = inject(I18nService);

  readonly value = input.required<string>();

  protected readonly formatted = computed(() =>
    formatPercentString(this.value(), this.i18n.locale()),
  );
}
