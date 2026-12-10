import { CdkTrapFocus } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, HostListener, input, output } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';

/**
 * Modal frame shared by every dialog: overlay, backdrop, `role="dialog"` panel and a header with a
 * close button. Project the title block with the `dialogHeader` attribute and the body as content.
 *
 * The ✕ button always emits `closed`; the backdrop and Escape do not while `busy` is set, so an
 * in-flight request is never abandoned by accident.
 *
 * Focus moves into the panel when it opens (the element marked `cdkFocusInitial`, else the first
 * tabbable one), Tab cycles inside it, and focus returns to where it was when the dialog closes.
 */
@Component({
  selector: 'app-dialog-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CdkTrapFocus, HlmButton, HlmCardImports],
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
