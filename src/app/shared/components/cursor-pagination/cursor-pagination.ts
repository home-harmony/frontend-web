import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { TranslatePipe } from '../../../core/i18n/pipes/translate';

@Component({
  selector: 'app-cursor-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButton, TranslatePipe],
  templateUrl: './cursor-pagination.html',
  styleUrl: './cursor-pagination.css',
})
export class CursorPagination {
  readonly hasMore = input.required<boolean>();
  readonly loading = input(false);
  readonly loadedCount = input<number | null>(null);
  readonly loadMore = output<void>();

  protected readonly showEndState = computed(
    () => !this.hasMore() && (this.loadedCount() ?? 0) > 0,
  );

  protected onLoadMore(): void {
    if (!this.loading() && this.hasMore()) {
      this.loadMore.emit();
    }
  }
}
