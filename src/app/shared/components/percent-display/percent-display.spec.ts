import { TestBed } from '@angular/core/testing';
import { I18nService } from '../../../core/i18n/services/i18n';
import { PercentDisplay } from './percent-display';

describe('PercentDisplay', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({ imports: [PercentDisplay] }).compileComponents();
  });

  it('renders the rate string unchanged in value and follows the active locale', async () => {
    const i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
    const fixture = TestBed.createComponent(PercentDisplay);
    fixture.componentRef.setInput('value', '24.99');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const text = () => el.querySelector('[data-testid="percent-display"]')?.textContent?.trim();
    expect(text()).toBe('24.99%');

    fixture.componentRef.setInput('value', '0.1');
    await fixture.whenStable();
    expect(text()).toBe('0.10%');

    await i18n.setLocale('ru');
    await fixture.whenStable();
    expect(text()).toBe(`0,10${String.fromCharCode(0xa0)}%`);
  });
});
