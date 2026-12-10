import { ChangeDetectionStrategy, Component, HostListener, input, output } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';

/**
 * Modal frame shared by every dialog: overlay, backdrop, `role="dialog"` panel and a header with a
 * close button. Project the title block with the `dialogHeader` attribute and the body as content.
 *
 * The ✕ button always emits `closed`; the backdrop and Escape do not while `busy` is set, so an
 * in-flight request is never abandoned by accident.
 */
@Component({
  selector: 'app-dialog-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButton, HlmCardImports],
  templateUrl: './dialog-shell.html',
})
export class DialogShell {
  /** Id of the projected title element, for `aria-labelledby`. */
  readonly titleId = input.required<string>();
  readonly closeLabel = input.required<string>();
  readonly maxWidth = input('28rem');
  readonly busy = input(false);
  readonly closed = output<void>();

  @HostListener('document:keydown.escape')
  protected dismiss(): void {
    if (!this.busy()) {
      this.closed.emit();
    }
  }
}
