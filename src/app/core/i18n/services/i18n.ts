import { Injectable, signal } from '@angular/core';
import { resolveProblemErrorKey } from '../../errors/utils/problem-details';
import { EN_MESSAGES, type TranslationKey } from '../models/messages-en';
import { RU_MESSAGES } from '../models/messages-ru';

export type SupportedLocale = 'en' | 'ru';

const LOCALE_STORAGE_KEY = 'fl_locale';

const PLURAL_FORMS = /^\s*(?:zero|one|two|few|many|other)=/;

const PLURAL_RULES: Record<SupportedLocale, Intl.PluralRules> = {
  en: new Intl.PluralRules('en'),
  ru: new Intl.PluralRules('ru'),
};

/** Picks the plural form of a `one=…|other=…` message; any other message is returned unchanged. */
function selectPluralForm(
  template: string,
  locale: SupportedLocale,
  count: string | number | undefined,
): string {
  if (!PLURAL_FORMS.test(template)) {
    return template;
  }
  const forms = new Map<string, string>();
  for (const part of template.split('|')) {
    const separator = part.indexOf('=');
    forms.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }
  const value = typeof count === 'number' ? count : Number(count);
  const category = Number.isFinite(value) ? PLURAL_RULES[locale].select(value) : 'other';
  return forms.get(category) ?? forms.get('other') ?? template;
}

const DICTIONARIES: Record<SupportedLocale, Record<TranslationKey, string>> = {
  en: EN_MESSAGES,
  ru: RU_MESSAGES,
};

@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly locale = signal<SupportedLocale>(this.detectInitialLocale());

  constructor() {
    this.syncDocumentLang(this.locale());
  }

  setLocale(locale: SupportedLocale): void {
    this.locale.set(locale);
    this.persistLocale(locale);
    this.syncDocumentLang(locale);
  }

  /**
   * Translates `key`, replacing `{{name}}` with `params.name`.
   *
   * A message written as plural forms, `one=… | few=… | many=… | other=…` (CLDR categories, any
   * subset that includes `other`), is chosen by `Intl.PluralRules` for the locale and
   * `params.count`; a missing category falls back to `other`.
   */
  t(key: TranslationKey, params?: Readonly<Record<string, string | number>>): string {
    const locale = this.locale();
    const template = selectPluralForm(DICTIONARIES[locale][key], locale, params?.['count']);
    if (!params) {
      return template;
    }
    return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
    );
  }

  translateError(error: unknown): string {
    return this.t(resolveProblemErrorKey(error));
  }

  private detectInitialLocale(): SupportedLocale {
    const stored = this.readStoredLocale();
    if (stored) {
      return stored;
    }
    if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('ru')) {
      return 'ru';
    }
    return 'en';
  }

  private readStoredLocale(): SupportedLocale | null {
    try {
      if (typeof localStorage === 'undefined') {
        return null;
      }
      const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
      return raw === 'en' || raw === 'ru' ? raw : null;
    } catch {
      return null;
    }
  }

  private persistLocale(locale: SupportedLocale): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      }
    } catch {
      // Ignore storage quota or restricted context failures.
    }
  }

  private syncDocumentLang(locale: SupportedLocale): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = locale;
    }
  }
}
