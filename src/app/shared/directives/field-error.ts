import { afterEveryRender, Directive, ElementRef, inject } from '@angular/core';

/**
 * Tells assistive technology which control a visible error belongs to (WCAG 3.3.1, 4.1.2):
 *
 * - `aria-invalid="true"` on the control exactly while an error message is shown for it;
 * - the messages' ids are added to the control's `aria-describedby`, after any hint it already
 *   names, and taken out again when the messages go.
 *
 * A control's messages are:
 * - the `.fl-field-error` inside its `.fl-field` block, when the block holds only that control, so
 *   templates keep their `@if (showError(...))` markup unchanged;
 * - any `.fl-field-error` whose `data-error-for` lists the control's id. This covers a message
 *   placed outside the block, or one about several controls (`data-error-for="from to"`). Control
 *   ids are page-wide, so they must be unique on the page.
 *
 * Applies itself to every signal-forms control; a control without signal forms opts in with
 * `appFieldError`.
 */
@Directive({
  selector: 'input[formField], select[formField], textarea[formField], [appFieldError]',
})
export class FieldError {
  /** Source of ids for messages whose preferred id is taken. */
  private static nextId = 0;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The error ids this directive added to `aria-describedby`, to remove exactly those. */
  private linked: readonly string[] = [];

  constructor() {
    afterEveryRender({
      earlyRead: () => errorsFor(this.host.nativeElement),
      write: (errors) => this.link(errors),
    });
  }

  private link(errors: readonly HTMLElement[]): void {
    const control = this.host.nativeElement;
    const errorIds = [...new Set(errors.map((error) => this.idOf(error, control)))];
    if (errorIds.join(' ') === this.linked.join(' ')) {
      return;
    }
    const others = (control.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id !== '' && !this.linked.includes(id));
    setOrRemove(control, 'aria-describedby', [...others, ...errorIds].join(' '));
    setOrRemove(control, 'aria-invalid', errorIds.length > 0 ? 'true' : '');
    this.linked = errorIds;
  }

  /**
   * A message keeps an id it already has. Otherwise it gets `<control id>-error`, or a numbered id
   * when that is taken, e.g. by a second message for the same control.
   */
  private idOf(error: HTMLElement, control: HTMLElement): string {
    if (error.id) {
      return error.id;
    }
    const preferred = control.id ? `${control.id}-error` : '';
    const taken = preferred === '' || control.ownerDocument.getElementById(preferred) !== null;
    error.id = taken ? `fl-field-error-${++FieldError.nextId}` : preferred;
    return error.id;
  }
}

function errorsFor(control: HTMLElement): HTMLElement[] {
  const errors: HTMLElement[] = [];
  const block = control.closest('.fl-field');
  if (block && block.querySelectorAll('input, select, textarea').length === 1) {
    const own = block.querySelector<HTMLElement>('.fl-field-error:not([data-error-for])');
    if (own) {
      errors.push(own);
    }
  }
  if (control.id) {
    const named = control.ownerDocument.querySelectorAll<HTMLElement>(
      '.fl-field-error[data-error-for]',
    );
    errors.push(...[...named].filter((error) => namesControl(error, control.id)));
  }
  return errors;
}

function namesControl(error: HTMLElement, controlId: string): boolean {
  return (error.getAttribute('data-error-for') ?? '').split(/\s+/).includes(controlId);
}

function setOrRemove(element: HTMLElement, name: string, value: string): void {
  if (value === '') {
    element.removeAttribute(name);
  } else if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}
