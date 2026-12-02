import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import type { TranslationKey } from '../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../core/i18n/pipes/translate';
import type { AccountKind } from '../../models/financial';

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

@Component({
  selector: 'app-account-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmBadge, TranslatePipe],
  templateUrl: './account-badge.html',
  styleUrl: './account-badge.css',
})
export class AccountBadge {
  readonly kind = input.required<AccountKind>();
  readonly name = input<string | null>(null);
  readonly lastFour = input<string | null>(null);
  readonly color = input<string | null>(null);

  protected readonly kindLabelKey = computed(
    (): TranslationKey => `accounts.kind.${this.kind()}` as const,
  );

  protected readonly safeColor = computed<string | null>(() => {
    const raw = this.color()?.trim() ?? '';
    return HEX_COLOR_PATTERN.test(raw) ? raw : null;
  });

  protected readonly normalizedLastFour = computed<string | null>(() => {
    const raw = this.lastFour()?.trim() ?? '';
    return raw.length > 0 ? raw : null;
  });
}
