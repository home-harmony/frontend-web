import type { SupportedLocale } from '../../core/i18n/services/i18n';

export type DecimalSign = 'positive' | 'negative' | 'zero';

export interface FormatMoneyOptions {
  readonly showPlusSign?: boolean;
}

export interface FormattedMoney {
  readonly sign: DecimalSign;
  readonly displayAmount: string;
  readonly currency: string;
  readonly fullText: string;
}

const DECIMAL_PATTERN = /^([+-])?(\d+)(?:\.(\d+))?$/;

/** Non-breaking space: RU thousands separator and the gap before `%`. */
const NBSP = String.fromCharCode(0xa0);

interface ParsedDecimalParts {
  readonly rawSign: '+' | '-' | '';
  readonly integerDigits: string;
  readonly fractionDigits: string;
}

export function parseDecimalSign(raw: string): DecimalSign {
  const parts = parseDecimalParts(raw);
  if (!parts) {
    return 'zero';
  }
  if (isAllZeroDigits(parts.integerDigits) && isAllZeroDigits(parts.fractionDigits)) {
    return 'zero';
  }
  return parts.rawSign === '-' ? 'negative' : 'positive';
}

export function formatMoneyString(
  amount: string,
  currency: string,
  locale: SupportedLocale,
  options: FormatMoneyOptions = {},
): FormattedMoney {
  const normalizedCurrency = currency.trim().toUpperCase();
  const groupSep = locale === 'ru' ? '\u00A0' : ',';
  const decimalSep = locale === 'ru' ? ',' : '.';
  const parts = parseDecimalParts(amount);

  if (!parts) {
    const fallback = `0${decimalSep}00`;
    return {
      sign: 'zero',
      displayAmount: fallback,
      currency: normalizedCurrency,
      fullText: normalizedCurrency ? `${fallback} ${normalizedCurrency}` : fallback,
    };
  }

  const normalizedInt = stripLeadingZeros(parts.integerDigits);
  const sign = resolveNormalizedSign(parts.rawSign, normalizedInt, parts.fractionDigits);
  const groupedInt = insertThousandsSeparator(normalizedInt, groupSep);
  const paddedFraction =
    parts.fractionDigits.length >= 2 ? parts.fractionDigits : parts.fractionDigits.padEnd(2, '0');
  const signPrefix = resolveSignPrefix(sign, options.showPlusSign ?? false);
  const displayAmount = `${signPrefix}${groupedInt}${decimalSep}${paddedFraction}`;

  return {
    sign,
    displayAmount,
    currency: normalizedCurrency,
    fullText: normalizedCurrency ? `${displayAmount} ${normalizedCurrency}` : displayAmount,
  };
}

/**
 * Formats a backend percent string (`annual_interest_rate_percent`, e.g. `"24.99"`) without float
 * math (rules §4): at least 2 decimals, extra trailing zeros dropped (`"18"` → `18.00`,
 * `"5.1250"` → `5.125`), locale separators, and the percent sign (`24.99%` in EN; in RU a comma
 * and a non-breaking space before the sign).
 * Unparsable input renders as `—`.
 */
export function formatPercentString(raw: string, locale: SupportedLocale): string {
  const parts = parseDecimalParts(raw);
  if (!parts) {
    return '—';
  }
  const groupSep = locale === 'ru' ? NBSP : ',';
  const decimalSep = locale === 'ru' ? ',' : '.';
  const normalizedInt = stripLeadingZeros(parts.integerDigits);
  const sign = resolveNormalizedSign(parts.rawSign, normalizedInt, parts.fractionDigits);
  const trimmedFraction = parts.fractionDigits.replace(/0+$/, '');
  const fraction = trimmedFraction.length >= 2 ? trimmedFraction : trimmedFraction.padEnd(2, '0');
  const signPrefix = resolveSignPrefix(sign, false);
  const number = `${signPrefix}${insertThousandsSeparator(normalizedInt, groupSep)}${decimalSep}${fraction}`;
  return locale === 'ru' ? `${number}${NBSP}%` : `${number}%`;
}

/** Fixed-point units with 4 decimals per whole unit (`'12.5'` → `125000n`). */
export const DECIMAL_SCALE = 10000n;

/**
 * Parses a decimal string into `DECIMAL_SCALE` units without float math (rules §4). Digits past the
 * fourth decimal are dropped; unparsable input yields `0n`.
 */
export function decimalToScaledUnits(raw: string): bigint {
  const parts = parseDecimalParts(raw);
  if (!parts) {
    return 0n;
  }
  const fraction = BigInt(parts.fractionDigits.slice(0, 4).padEnd(4, '0'));
  const units = BigInt(parts.integerDigits) * DECIMAL_SCALE + fraction;
  return parts.rawSign === '-' ? -units : units;
}

function parseDecimalParts(raw: string): ParsedDecimalParts | null {
  const trimmed = raw.trim();
  const match = DECIMAL_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }
  const rawSign = match[1] === '+' || match[1] === '-' ? match[1] : '';
  const integerDigits = match[2] ?? '0';
  const fractionDigits = match[3] ?? '';
  return { rawSign, integerDigits, fractionDigits };
}

function stripLeadingZeros(digits: string): string {
  const stripped = digits.replace(/^0+/, '');
  return stripped.length > 0 ? stripped : '0';
}

function isAllZeroDigits(digits: string): boolean {
  for (const ch of digits) {
    if (ch !== '0') {
      return false;
    }
  }
  return true;
}

function resolveNormalizedSign(
  rawSign: '+' | '-' | '',
  normalizedInt: string,
  fractionDigits: string,
): DecimalSign {
  if (normalizedInt === '0' && isAllZeroDigits(fractionDigits)) {
    return 'zero';
  }
  return rawSign === '-' ? 'negative' : 'positive';
}

function resolveSignPrefix(sign: DecimalSign, showPlusSign: boolean): string {
  if (sign === 'negative') {
    return '-';
  }
  if (sign === 'positive' && showPlusSign) {
    return '+';
  }
  return '';
}

function insertThousandsSeparator(digits: string, separator: string): string {
  let result = '';
  let count = 0;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    if (count > 0 && count % 3 === 0) {
      result = `${separator}${result}`;
    }
    result = `${digits[i]}${result}`;
    count += 1;
  }
  return result;
}
