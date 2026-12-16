import { TestBed } from '@angular/core/testing';
import { I18nService } from './i18n';
import { EN_MESSAGES, type TranslationKey } from '../models/messages-en';
import { RU_MESSAGES } from '../models/messages-ru';

describe('I18nService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    TestBed.configureTestingModule({});
  });

  it('maintains strict key parity and non-empty translations between EN and RU', () => {
    const enKeys = Object.keys(EN_MESSAGES).sort();
    const ruKeys = Object.keys(RU_MESSAGES).sort();

    expect(ruKeys).toEqual(enKeys);

    for (const key of enKeys as TranslationKey[]) {
      expect(EN_MESSAGES[key].trim().length).toBeGreaterThan(0);
      expect(RU_MESSAGES[key].trim().length).toBeGreaterThan(0);
    }
  });

  it('switches locales, persists to localStorage, and syncs document lang', async () => {
    const service = TestBed.inject(I18nService);

    await service.setLocale('ru');
    expect(service.locale()).toBe('ru');
    expect(localStorage.getItem('fl_locale')).toBe('ru');
    expect(document.documentElement.lang).toBe('ru');
    expect(service.t('roles.owner')).toBe('Владелец');

    await service.setLocale('en');
    expect(service.locale()).toBe('en');
    expect(localStorage.getItem('fl_locale')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(service.t('roles.owner')).toBe('Owner');
  });

  it('supports {{param}} interpolation', async () => {
    const service = TestBed.inject(I18nService);

    await service.setLocale('en');
    expect(service.t('common.welcome', { name: 'Alice' })).toBe('Welcome, Alice');
    expect(service.t('common.welcome')).toBe('Welcome, {{name}}');

    await service.setLocale('ru');
    expect(service.t('common.welcome', { name: 'Алиса' })).toBe('Добро пожаловать, Алиса');
  });

  it('chooses plural forms with Intl.PluralRules for the locale (one / few / many / other)', async () => {
    const service = TestBed.inject(I18nService);

    await service.setLocale('en');
    expect(service.t('planner.months', { count: 1 })).toBe('1 month');
    expect(service.t('planner.months', { count: 0 })).toBe('0 months');
    expect(service.t('planner.months', { count: 22 })).toBe('22 months');

    await service.setLocale('ru');
    expect(service.t('planner.months', { count: 1 })).toBe('1 месяц');
    expect(service.t('planner.months', { count: 21 })).toBe('21 месяц');
    expect(service.t('planner.months', { count: 3 })).toBe('3 месяца');
    expect(service.t('planner.months', { count: 5 })).toBe('5 месяцев');
    expect(service.t('planner.months', { count: 11 })).toBe('11 месяцев');
    expect(service.t('loanKinds.usedBy', { count: 2 })).toBe('2 кредита');
  });

  it('falls back to the other form when the count is missing or the category has no form', async () => {
    const service = TestBed.inject(I18nService);

    await service.setLocale('en');
    expect(service.t('planner.months')).toBe('{{count}} months');
    expect(service.t('pagination.showingCount', { count: 1 })).toBe('Showing 1 item');

    await service.setLocale('ru');
    // Russian keeps one form here: a message without plural forms is used as is.
    expect(service.t('pagination.showingCount', { count: 1 })).toBe('Показано: 1');
  });

  it('preloads Russian messages via init() when fl_locale is ru', async () => {
    localStorage.setItem('fl_locale', 'ru');
    const service = TestBed.inject(I18nService);

    await service.init();

    expect(service.locale()).toBe('ru');
    expect(service.t('roles.owner')).toBe('Владелец');
  });

  it('ignores a stale RU load if switched back to EN before completion', async () => {
    const service = TestBed.inject(I18nService);

    const ruPromise = service.setLocale('ru');
    await service.setLocale('en');
    await ruPromise;

    expect(service.locale()).toBe('en');
    expect(service.t('roles.owner')).toBe('Owner');
  });

  it('writes every plural message with an other form, in both locales', () => {
    for (const messages of [EN_MESSAGES, RU_MESSAGES]) {
      for (const template of Object.values(messages)) {
        if (/^\s*(?:zero|one|two|few|many|other)=/.test(template)) {
          expect(template).toMatch(/(?:^|\|)\s*other=/);
        }
      }
    }
  });
});
