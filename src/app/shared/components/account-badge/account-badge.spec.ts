import { TestBed } from '@angular/core/testing';
import { I18nService } from '../../../core/i18n/services/i18n';
import type { AccountKind } from '../../models/financial';
import { AccountBadge } from './account-badge';

describe('AccountBadge', () => {
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AccountBadge],
    }).compileComponents();

    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  it.each([
    ['credit_card', 'Credit Card', 'Кредитная карта'],
    ['debit_card', 'Debit Card', 'Дебетовая карта'],
    ['cash', 'Cash', 'Наличные'],
    ['bank_account', 'Bank Account', 'Банковский счёт'],
  ] as const)(
    'renders localized kind %s in EN and RU',
    async (kind: AccountKind, enLabel: string, ruLabel: string) => {
      const fixture = TestBed.createComponent(AccountBadge);
      fixture.componentRef.setInput('kind', kind);
      await fixture.whenStable();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain(enLabel);

      await i18n.setLocale('ru');
      await fixture.whenStable();
      expect(el.textContent).toContain(ruLabel);
    },
  );

  it('renders optional name, lastFour digits, and sanitizes hex color swatch', async () => {
    const fixture = TestBed.createComponent(AccountBadge);
    fixture.componentRef.setInput('kind', 'debit_card');
    fixture.componentRef.setInput('name', 'Main Card');
    fixture.componentRef.setInput('lastFour', '4242');
    fixture.componentRef.setInput('color', '#1A5F3E');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Main Card');
    expect(el.textContent).toContain('•••• 4242');
    expect(el.querySelector('.account-swatch')).not.toBeNull();

    fixture.componentRef.setInput('color', 'javascript:alert(1)');
    await fixture.whenStable();
    expect(el.querySelector('.account-swatch')).toBeNull();
  });
});
