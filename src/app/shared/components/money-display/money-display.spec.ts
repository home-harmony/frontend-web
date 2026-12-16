import { TestBed } from '@angular/core/testing';
import { I18nService } from '../../../core/i18n/services/i18n';
import { MoneyDisplay } from './money-display';

describe('MoneyDisplay', () => {
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [MoneyDisplay],
    }).compileComponents();

    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  it('renders formatted positive, negative, and zero decimal strings with data attributes', async () => {
    const fixture = TestBed.createComponent(MoneyDisplay);
    fixture.componentRef.setInput('amount', '99999999999999999.99');
    fixture.componentRef.setInput('currency', 'usd');
    fixture.componentRef.setInput('tone', 'signed');
    fixture.componentRef.setInput('showPlusSign', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const root = el.querySelector('.money-display')!;
    expect(root.getAttribute('data-sign')).toBe('positive');
    expect(root.getAttribute('data-tone')).toBe('signed');
    expect(el.querySelector('.money-amount')?.textContent?.trim()).toBe(
      '+99,999,999,999,999,999.99',
    );
    expect(el.querySelector('.money-currency')?.textContent?.trim()).toBe('USD');

    fixture.componentRef.setInput('amount', '-450.25');
    await fixture.whenStable();
    expect(root.getAttribute('data-sign')).toBe('negative');
    expect(el.querySelector('.money-amount')?.textContent?.trim()).toBe('-450.25');

    fixture.componentRef.setInput('amount', '-0.00');
    await fixture.whenStable();
    expect(root.getAttribute('data-sign')).toBe('zero');
    expect(el.querySelector('.money-amount')?.textContent?.trim()).toBe('0.00');
  });

  it('reactively updates number formatting when I18nService switches between EN and RU', async () => {
    const fixture = TestBed.createComponent(MoneyDisplay);
    fixture.componentRef.setInput('amount', '12500.5');
    fixture.componentRef.setInput('currency', 'MDL');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.money-amount')?.textContent?.trim()).toBe('12,500.50');

    await i18n.setLocale('ru');
    await fixture.whenStable();
    expect(el.querySelector('.money-amount')?.textContent?.trim()).toBe('12\u00A0500,50');
  });
});
