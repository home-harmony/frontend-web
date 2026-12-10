import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogShell } from './dialog-shell';

@Component({
  imports: [DialogShell],
  template: `
    <button type="button" id="opener" (click)="open.set(true)">Open</button>
    @if (open()) {
      <app-dialog-shell titleId="t" closeLabel="Close" [busy]="busy()" (closed)="open.set(false)">
        <h2 dialogHeader id="t">Title</h2>
        <input id="first-field" cdkFocusInitial />
        <button type="button" id="last-button">Save</button>
      </app-dialog-shell>
    }
  `,
})
class Host {
  readonly open = signal(false);
  readonly busy = signal(false);
}

describe('DialogShell', () => {
  beforeEach(() => {
    // jsdom has no layout, so the CDK would treat every element as hidden and never focus one.
    TestBed.configureTestingModule({
      providers: [
        {
          provide: InteractivityChecker,
          useValue: {
            isDisabled: (element: HTMLElement) => element.hasAttribute('disabled'),
            isVisible: () => true,
            isFocusable: () => true,
            isTabbable: (element: HTMLElement) => element.tabIndex >= 0,
          },
        },
      ],
    });
  });

  async function openDialog(): Promise<{ host: Host; el: HTMLElement; settle: () => Promise<void> }> {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    const settle = async (): Promise<void> => {
      await fixture.whenStable();
      // The CDK focus trap captures focus after a render tick.
      await new Promise((resolve) => setTimeout(resolve));
    };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const opener = el.querySelector<HTMLButtonElement>('#opener')!;
    opener.focus();
    opener.click();
    await settle();
    return { host: fixture.componentInstance, el, settle };
  }

  afterEach(() => {
    document.body.querySelectorAll('[ng-version]').forEach((node) => node.remove());
  });

  it('labels the panel as a modal dialog and moves focus into it', async () => {
    const { el } = await openDialog();
    const panel = el.querySelector('[role="dialog"]')!;
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('aria-labelledby')).toBe('t');
    expect(document.activeElement?.id).toBe('first-field');
  });

  it('returns focus to the opener when it closes', async () => {
    const { el, settle } = await openDialog();
    expect(document.activeElement?.id).toBe('first-field');
    el.querySelector<HTMLButtonElement>('[aria-label="Close"]:not([tabindex])')!.click();
    await settle();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.id).toBe('opener');
  });

  it('ignores Escape while busy', async () => {
    const { host, el, settle } = await openDialog();
    host.busy.set(true);
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();

    host.busy.set(false);
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });
});
