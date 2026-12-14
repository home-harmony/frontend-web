import { afterEveryRender, Directive, ElementRef, inject } from '@angular/core';

const STEPS: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * Keyboard behaviour of a `role="radio"` button group (WAI-ARIA APG radio group pattern):
 *
 * - one tab stop: the checked radio, or the first enabled one when none is checked (roving
 *   `tabindex`);
 * - arrow keys move to the next or previous enabled radio, wrapping, and select it by clicking it,
 *   so the component's own `(click)` handler stays the only place that changes the value.
 *
 * Children mark themselves with `role="radio"` and `aria-checked`; the directive owns their
 * `tabindex`.
 */
@Directive({
  selector: '[appRadioGroup]',
  host: {
    role: 'radiogroup',
    '(keydown)': 'onKeydown($event)',
  },
})
export class RadioGroup {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterEveryRender({ write: () => this.syncTabStops() });
  }

  protected onKeydown(event: KeyboardEvent): void {
    const step = STEPS[event.key];
    if (step === undefined || !(event.target instanceof HTMLElement)) {
      return;
    }
    const radios = this.enabledRadios();
    const current = event.target.closest<HTMLElement>('[role="radio"]');
    const index = current ? radios.indexOf(current) : -1;
    if (index === -1) {
      return;
    }
    event.preventDefault();
    const next = radios[(index + step + radios.length) % radios.length];
    // The click selects; the tab stop follows `aria-checked` after the next render.
    next.click();
    next.focus();
  }

  private radios(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[role="radio"]'));
  }

  private enabledRadios(): HTMLElement[] {
    return this.radios().filter((radio) => !radio.hasAttribute('disabled'));
  }

  private syncTabStops(): void {
    const radios = this.radios();
    const stop =
      radios.find((radio) => radio.getAttribute('aria-checked') === 'true') ??
      radios.find((radio) => !radio.hasAttribute('disabled'));
    for (const radio of radios) {
      const tabIndex = radio === stop ? '0' : '-1';
      if (radio.getAttribute('tabindex') !== tabIndex) {
        radio.setAttribute('tabindex', tabIndex);
      }
    }
  }
}
