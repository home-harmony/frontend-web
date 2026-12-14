import { formatDateTime } from './date-time-format';

describe('formatDateTime', () => {
  const NANOSECOND_TIMESTAMP = '2026-12-19T18:24:03.626558903Z';

  /** ICU versions differ in the space they put before `PM` (U+0020 or U+202F). */
  const normalizeSpaces = (text: string): string => text.replace(/\s/g, ' ');

  it('formats a nanosecond wire timestamp as a localized EN date and time', () => {
    expect(normalizeSpaces(formatDateTime(NANOSECOND_TIMESTAMP, 'en', 'UTC'))).toBe(
      'Dec 19, 2026, 6:24 PM',
    );
  });

  it('formats the same timestamp in RU', () => {
    expect(normalizeSpaces(formatDateTime(NANOSECOND_TIMESTAMP, 'ru', 'UTC'))).toBe(
      '19 дек. 2026 г., 18:24',
    );
  });

  it('returns the input unchanged when it is not a timestamp', () => {
    expect(formatDateTime('not-a-date', 'en', 'UTC')).toBe('not-a-date');
  });
});
