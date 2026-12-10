import type { FieldTree } from '@angular/forms/signals';

/** A field error is shown once the field was touched (blur or a `submit()` attempt). */
export function showFieldError(field: FieldTree<unknown>): boolean {
  const state = field();
  return state.touched() && state.invalid();
}
