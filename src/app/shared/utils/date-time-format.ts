import type { SupportedLocale } from '../../core/i18n/services/i18n';

/**
 * Formats a wire timestamp (RFC 3339, e.g. `2026-12-19T18:24:03.626558903Z`) as a
 * localized date and time in the reader's time zone, e.g. `Dec 19, 2026, 6:24 PM` (EN)
 * or `19 дек. 2026 г., 18:24` (RU). Digits past milliseconds are ignored. Returns the
 * input unchanged when it is not a valid timestamp, so a bad value stays visible.
 *
 * `timeZone` exists for tests; screens leave it out.
 */
export function formatDateTime(iso: string, locale: SupportedLocale, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}
