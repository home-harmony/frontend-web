import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { RadioGroup } from './radio-group';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RadioGroup],
  template: `
    <div appRadioGroup aria-label="Size">
      @for (option of options; track option) {
        <button
          type="button"
          role="radio"
          [attr.data-option]="option"
          [attr.aria-checked]="value() === option"
          [disabled]="option === disabledOption()"
          (click)="value.set(option)"
        >
          {{ option }}
        </button>
      }
    </div>
  `,
})
class HostComponent {
  readonly options = ['s', 'm', 'l'] as const;
  readonly value = signal<string | null>('m');
  readonly disabledOption = signal<string | null>(null);
}

describe('RadioGroup', () => {
  let fixture: ComponentFixture<HostComponent>;
  let el: HTMLElement;

  const radio = (option: string) =>
    el.querySelector<HTMLButtonElement>(`[data-option="${option}"]`)!;
  const tabIndexes = () => ['s', 'm', 'l'].map((option) => radio(option).getAttribute('tabindex'));

  async function press(option: string, key: string): Promise<KeyboardEvent> {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    radio(option).focus();
    radio(option).dispatchEvent(event);
    await fixture.whenStable();
    return event;
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  it('sets role="radiogroup" and makes the checked radio the only tab stop', () => {
    expect(el.querySelector('[appRadioGroup]')?.getAttribute('role')).toBe('radiogroup');
    expect(tabIndexes()).toEqual(['-1', '0', '-1']);
  });

  it('makes the first enabled radio the tab stop when none is checked', async () => {
    fixture.componentInstance.value.set(null);
    fixture.componentInstance.disabledOption.set('s');
    await fixture.whenStable();

    expect(tabIndexes()).toEqual(['-1', '0', '-1']);
  });

  it('moves and selects with the arrow keys, wrapping at both ends', async () => {
    const right = await press('m', 'ArrowRight');
    expect(right.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.value()).toBe('l');
    expect(document.activeElement).toBe(radio('l'));
    expect(tabIndexes()).toEqual(['-1', '-1', '0']);

    await press('l', 'ArrowDown');
    expect(fixture.componentInstance.value()).toBe('s');

    await press('s', 'ArrowLeft');
    expect(fixture.componentInstance.value()).toBe('l');

    await press('l', 'ArrowUp');
    expect(fixture.componentInstance.value()).toBe('m');
  });

  it('skips disabled radios and ignores other keys', async () => {
    fixture.componentInstance.disabledOption.set('l');
    await fixture.whenStable();

    await press('m', 'ArrowRight');
    expect(fixture.componentInstance.value()).toBe('s');

    const tab = await press('s', 'Tab');
    expect(tab.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.value()).toBe('s');
  });
});
