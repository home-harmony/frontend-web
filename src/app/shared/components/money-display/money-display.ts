import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18nService } from '../../../core/i18n/services/i18n';
import { formatMoneyString } from '../../utils/decimal-format';

@Component({
  selector: 'app-money-display',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './money-display.html',
  styleUrl: './money-display.css',
})
export class MoneyDisplay {
  private readonly i18n = inject(I18nService);

  readonly amount = input.required<string>();
  readonly currency = input.required<string>();
  readonly showPlusSign = input(false);
  readonly tone = input<'neutral' | 'signed'>('neutral');
  readonly size = input<'sm' | 'md' | 'lg'>('md');

  protected readonly formatted = computed(() =>
    formatMoneyString(this.amount(), this.currency(), this.i18n.locale(), {
      showPlusSign: this.showPlusSign(),
    }),
  );
}
