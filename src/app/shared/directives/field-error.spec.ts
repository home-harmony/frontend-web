import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, FormField, required } from '@angular/forms/signals';
import { showFieldError } from '../utils/form-field';
import { FieldError } from './field-error';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FieldError, FormField],
  template: `
    <div class="fl-field">
      <input id="name" aria-describedby="name-hint" [formField]="f.name" />
      <p id="name-hint">Hint</p>
      @if (showError(f.name)) {
        <p class="fl-field-error">Name is required.</p>
      }
    </div>
    <div class="fl-field">
      <input id="plain" appFieldError />
      @if (plainInvalid()) {
        <p id="own-id" class="fl-field-error">Too long.</p>
      }
    </div>
    <div class="fl-field">
      <input id="from" [formField]="f.from" />
      <input id="to" [formField]="f.to" />
      <p class="fl-field-error">Either date is wrong.</p>
    </div>
    <div class="fl-field"><input id="a" appFieldError /></div>
    <div class="fl-field"><input id="b" appFieldError /></div>
    @if (nameAlsoNamed()) {
      <p class="fl-field-error" data-error-for="name">Name and plain do not add up.</p>
    }
    @if (pairInvalid()) {
      <p class="fl-field-error" data-error-for="a b">A and B must differ.</p>
    }
  `,
})
class Host {
  protected readonly showError = showFieldError;
  private readonly model = signal({ name: '', from: '', to: '' });
  protected readonly f = form(this.model, (p) => required(p.name));
  readonly plainInvalid = signal(false);
  readonly pairInvalid = signal(false);
  readonly nameAlsoNamed = signal(false);

  touchName(): void {
    this.f.name().markAsTouched();
  }

  setName(value: string): void {
    this.f.name().value.set(value);
  }
}

describe('FieldError', () => {
  let fixture: ComponentFixture<Host>;
  let el: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    el = fixture.nativeElement as HTMLElement;
  });

  const control = (id: string) => el.querySelector<HTMLInputElement>(`#${id}`)!;

  it('marks a signal-forms control invalid and links its message while the message is shown', async () => {
    expect(control('name').hasAttribute('aria-invalid')).toBe(false);
    expect(control('name').getAttribute('aria-describedby')).toBe('name-hint');

    fixture.componentInstance.touchName();
    await fixture.whenStable();
    expect(control('name').getAttribute('aria-invalid')).toBe('true');
    expect(control('name').getAttribute('aria-describedby')).toBe('name-hint name-error');
    expect(el.querySelector('#name-error')?.textContent).toContain('Name is required.');

    fixture.componentInstance.setName('Ana');
    await fixture.whenStable();
    expect(control('name').hasAttribute('aria-invalid')).toBe(false);
    expect(control('name').getAttribute('aria-describedby')).toBe('name-hint');
  });

  it('works on a control without signal forms and keeps the message id it has', async () => {
    fixture.componentInstance.plainInvalid.set(true);
    await fixture.whenStable();
    expect(control('plain').getAttribute('aria-invalid')).toBe('true');
    expect(control('plain').getAttribute('aria-describedby')).toBe('own-id');

    fixture.componentInstance.plainInvalid.set(false);
    await fixture.whenStable();
    expect(control('plain').hasAttribute('aria-invalid')).toBe(false);
    expect(control('plain').hasAttribute('aria-describedby')).toBe(false);
  });

  it('links a message outside the blocks to every control its data-error-for names', async () => {
    fixture.componentInstance.pairInvalid.set(true);
    await fixture.whenStable();
    const errorId = el.querySelector('[data-error-for]')!.id;
    for (const id of ['a', 'b']) {
      expect(control(id).getAttribute('aria-invalid')).toBe('true');
      expect(control(id).getAttribute('aria-describedby')).toBe(errorId);
    }

    fixture.componentInstance.pairInvalid.set(false);
    await fixture.whenStable();
    expect(control('a').hasAttribute('aria-invalid')).toBe(false);
    expect(control('b').hasAttribute('aria-describedby')).toBe(false);
  });

  it('gives a second message for the same control its own id', async () => {
    fixture.componentInstance.touchName();
    fixture.componentInstance.nameAlsoNamed.set(true);
    await fixture.whenStable();
    const ids = control('name').getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) {
      expect(el.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
    }
  });

  it('leaves a block with several controls alone: the message could be about either', () => {
    expect(control('from').hasAttribute('aria-invalid')).toBe(false);
    expect(control('to').hasAttribute('aria-describedby')).toBe(false);
  });
});
