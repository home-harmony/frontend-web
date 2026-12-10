import { formatMoneyString, formatPercentString, parseDecimalSign } from './decimal-format';

describe('decimal-format', () => {
  it('detects sign accurately for positive, negative, zero, and signed zero strings', () => {
    expect(parseDecimalSign('125.50')).toBe('positive');
    expect(parseDecimalSign('+0.01')).toBe('positive');
    expect(parseDecimalSign('-42.10')).toBe('negative');
    expect(parseDecimalSign('0')).toBe('zero');
    expect(parseDecimalSign('-0')).toBe('zero');
    expect(parseDecimalSign('-0.00')).toBe('zero');
    expect(parseDecimalSign('+0.0000')).toBe('zero');
  });

  it('formats 20-digit amounts without float precision loss in EN and RU locales', () => {
    const en = formatMoneyString('99999999999999999.99', 'usd', 'en');
    expect(en).toEqual({
      sign: 'positive',
      displayAmount: '99,999,999,999,999,999.99',
      currency: 'USD',
      fullText: '99,999,999,999,999,999.99 USD',
    });

    const ru = formatMoneyString('99999999999999999.99', 'MDL', 'ru');
    expect(ru).toEqual({
      sign: 'positive',
      displayAmount: '99\u00A0999\u00A0999\u00A0999\u00A0999\u00A0999,99',
      currency: 'MDL',
      fullText: '99\u00A0999\u00A0999\u00A0999\u00A0999\u00A0999,99 MDL',
    });
  });

  it('normalizes negative zero and pads fewer than 2 decimal digits', () => {
    expect(formatMoneyString('-0.00', 'EUR', 'en', { showPlusSign: true })).toEqual({
      sign: 'zero',
      displayAmount: '0.00',
      currency: 'EUR',
      fullText: '0.00 EUR',
    });

    expect(formatMoneyString('42', 'USD', 'en')).toEqual({
      sign: 'positive',
      displayAmount: '42.00',
      currency: 'USD',
      fullText: '42.00 USD',
    });

    expect(formatMoneyString('-1234.5', 'MDL', 'ru')).toEqual({
      sign: 'negative',
      displayAmount: '-1\u00A0234,50',
      currency: 'MDL',
      fullText: '-1\u00A0234,50 MDL',
    });
  });

  it('preserves 4-decimal FX precision and optional plus prefix', () => {
    expect(formatMoneyString('17.8450', 'MDL', 'en', { showPlusSign: true })).toEqual({
      sign: 'positive',
      displayAmount: '+17.8450',
      currency: 'MDL',
      fullText: '+17.8450 MDL',
    });

    expect(formatMoneyString('-0.0025', 'EUR', 'ru', { showPlusSign: true })).toEqual({
      sign: 'negative',
      displayAmount: '-0,0025',
      currency: 'EUR',
      fullText: '-0,0025 EUR',
    });
  });

  it('formats percent strings without float math, keeping 2..n decimals', () => {
    expect(formatPercentString('24.99', 'en')).toBe('24.99%');
    expect(formatPercentString('18', 'en')).toBe('18.00%');
    expect(formatPercentString('5.1250', 'en')).toBe('5.125%');
    expect(formatPercentString('0.0001', 'en')).toBe('0.0001%');
    expect(formatPercentString('999.9999', 'en')).toBe('999.9999%');
    expect(formatPercentString('1000', 'en')).toBe('1,000.00%');
    expect(formatPercentString('0', 'en')).toBe('0.00%');
    const nbsp = String.fromCharCode(0xa0);
    expect(formatPercentString('24.99', 'ru')).toBe(`24,99${nbsp}%`);
    expect(formatPercentString('1000.5', 'ru')).toBe(`1${nbsp}000,50${nbsp}%`);
    expect(formatPercentString('abc', 'en')).toBe('—');
  });
});
