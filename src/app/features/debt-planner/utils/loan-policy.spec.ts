import type { LoanResponse } from '../models/debt-dto';
import {
  accountShortLabel,
  addDecimals,
  isLinkableKind,
  linkableCards,
  canRecordFromAccount,
  hasRecordingRights,
  dayOfIsoDate,
  isDecimalGreater,
  isPaymentSplitBalanced,
  isValidNonNegativeAmount,
  payerAccountsFor,
  convertAtRate,
  formatRate,
  impliedRate,
  paymentDateWindow,
  shiftAnchoredMonth,
  isDueDayConsistent,
  isValidLoanText,
  isValidPositiveAmount,
  isValidRatePercent,
  loanKindLabel,
  nextDueLoan,
  parseDueDay,
  scaledUnitsToDecimal,
  sumByCurrency,
} from './loan-policy';

describe('loan-policy', () => {
  it('bounds loan text to 1..200 trimmed characters', () => {
    expect(isValidLoanText('  Mortgage ')).toBe(true);
    expect(isValidLoanText('   ')).toBe(false);
    expect(isValidLoanText('a'.repeat(200))).toBe(true);
    expect(isValidLoanText('a'.repeat(201))).toBe(false);
  });

  it('accepts positive decimal strings only', () => {
    expect(isValidPositiveAmount('4950.00')).toBe(true);
    expect(isValidPositiveAmount('0.01')).toBe(true);
    expect(isValidPositiveAmount('0.00')).toBe(false);
    expect(isValidPositiveAmount('-5')).toBe(false);
    expect(isValidPositiveAmount('1,000.00')).toBe(false);
    expect(isValidPositiveAmount('1.23456')).toBe(false);
  });

  it('accepts rates from 0 to 999.9999 with up to 4 decimals', () => {
    expect(isValidRatePercent('0')).toBe(true);
    expect(isValidRatePercent('24.99')).toBe(true);
    expect(isValidRatePercent('999.9999')).toBe(true);
    expect(isValidRatePercent('1000')).toBe(false);
    expect(isValidRatePercent('8.12345')).toBe(false);
    expect(isValidRatePercent('8,5')).toBe(false);
  });

  it('reads the day of an ISO date', () => {
    expect(dayOfIsoDate('2027-01-05')).toBe(5);
    expect(dayOfIsoDate('not a date')).toBeNull();
  });

  it('checks the due day against the month end (LN-49)', () => {
    expect(isDueDayConsistent('2027-01-05', 5)).toBe(true);
    expect(isDueDayConsistent('2027-01-05', 6)).toBe(false);
    expect(isDueDayConsistent('2027-02-28', 31)).toBe(true);
    expect(isDueDayConsistent('2028-02-29', 30)).toBe(true);
    expect(isDueDayConsistent('2027-04-30', 31)).toBe(true);
    expect(isDueDayConsistent('2027-03-30', 31)).toBe(false);
  });

  it('parses the due-day input', () => {
    expect(parseDueDay('')).toBeNull();
    expect(parseDueDay(' 31 ')).toBe(31);
    expect(parseDueDay('0')).toBe('invalid');
    expect(parseDueDay('32')).toBe('invalid');
    expect(parseDueDay('5.5')).toBe('invalid');
  });

  it('sums per currency without mixing or floats', () => {
    expect(
      sumByCurrency([
        { amount: '412300.00', currency: 'MDL' },
        { amount: '0.10', currency: 'EUR' },
        { amount: '96420.005', currency: 'MDL' },
        { amount: '0.20', currency: 'EUR' },
      ]),
    ).toEqual([
      { currency: 'EUR', amount: '0.30' },
      { currency: 'MDL', amount: '508720.005' },
    ]);
  });

  it('formats scaled units with at least two decimals', () => {
    expect(scaledUnitsToDecimal(0n)).toBe('0.00');
    expect(scaledUnitsToDecimal(41230000n)).toBe('4123.00');
    expect(scaledUnitsToDecimal(12345n)).toBe('1.2345');
    expect(scaledUnitsToDecimal(-5000n)).toBe('-0.50');
  });

  it('checks a payment split on decimal strings', () => {
    expect(isPaymentSplitBalanced('4950.00', '2029.54', '2920.46')).toBe(true);
    expect(isPaymentSplitBalanced('0.3', '0.1', '0.2')).toBe(true);
    expect(isPaymentSplitBalanced('4950.00', '2029.54', '2900.00')).toBe(false);
    expect(isValidNonNegativeAmount('0.00')).toBe(true);
    expect(isValidNonNegativeAmount('-1')).toBe(false);
    expect(addDecimals('412300.00', '2015.36')).toBe('414315.36');
    expect(addDecimals('412300.00', '2029.54', -1)).toBe('410270.46');
    expect(isDecimalGreater('412300.01', '412300.00')).toBe(true);
    expect(isDecimalGreater('100', '100.00')).toBe(false);
  });

  it('lists payer accounts by recording rights, the loan currency first (UI-2, LD-21, LN-55)', () => {
    const accounts = [
      { id: 'mine-eur', owner_member_id: 'm-1', currency: 'EUR', deleted_at: null },
      { id: 'mine-mdl', owner_member_id: 'm-1', currency: 'MDL', deleted_at: null },
      { id: 'other-mdl', owner_member_id: 'm-2', currency: 'MDL', deleted_at: null },
      { id: 'gone', owner_member_id: 'm-1', currency: 'MDL', deleted_at: '2026-01-01T00:00:00Z' },
    ];
    const ids = (canAny: boolean, canOwn: boolean): string[] =>
      payerAccountsFor(accounts, 'MDL', 'm-1', canAny, canOwn).map((a) => a.id);
    expect(ids(true, true)).toEqual(['mine-mdl', 'other-mdl', 'mine-eur']);
    expect(ids(false, true)).toEqual(['mine-mdl', 'mine-eur']);
    expect(ids(false, false)).toEqual([]);
    expect(canRecordFromAccount(accounts[0], null, false, true)).toBe(false);
    // Reversal ignores a later deletion of the payment's account (api-design §2.5).
    expect(canRecordFromAccount(accounts[3], 'm-1', false, true)).toBe(false);
    expect(hasRecordingRights(accounts[3], 'm-1', false, true)).toBe(true);
    expect(hasRecordingRights(accounts[2], 'm-1', false, true)).toBe(false);
  });

  it('converts at a rate and reads rates without floats (LN-55, mock M13)', () => {
    expect(convertAtRate('250.00', '19.50000000')).toBe('4875.00');
    // 0.125 and 0.135 round half-even to 0.12 and 0.14.
    expect(convertAtRate('0.25', '0.50000000')).toBe('0.12');
    expect(convertAtRate('0.27', '0.50000000')).toBe('0.14');
    expect(impliedRate('4905.00', '250.00')).toBe('19.6200');
    expect(impliedRate('1', '0')).toBeNull();
    expect(formatRate('19.50000000')).toBe('19.5000');
    expect(formatRate('0.05128205')).toBe('0.05128205');
  });

  it('computes the payment date window (LN-50)', () => {
    const now = new Date('2026-12-10T22:30:00Z');
    expect(paymentDateWindow('2019-03-05', '2026-12-05', now)).toEqual({
      min: '2026-12-05',
      max: '2026-12-11',
    });
    expect(paymentDateWindow('2026-12-08', null, now).min).toBe('2026-12-08');
    expect(paymentDateWindow('2026-12-31', null, new Date('2026-12-31T10:00:00Z')).max).toBe(
      '2027-01-01',
    );
  });

  it('shifts the schedule by one anchored month like the backend', () => {
    expect(shiftAnchoredMonth('2027-01-05', 5, 1)).toBe('2027-02-05');
    expect(shiftAnchoredMonth('2027-01-31', 31, 1)).toBe('2027-02-28');
    expect(shiftAnchoredMonth('2026-12-31', 31, 1)).toBe('2027-01-31');
    expect(shiftAnchoredMonth('2027-01-05', 5, -1)).toBe('2026-12-05');
    expect(shiftAnchoredMonth('2027-03-31', 31, -1)).toBe('2027-02-28');
  });

  it('translates system kinds by code and keeps family kind names', () => {
    const t = (key: string): string => `t:${key}`;
    expect(loanKindLabel({ is_system: true, code: 'heloc', name: 'HELOC' }, t)).toBe(
      't:debt.kind.heloc',
    );
    expect(
      loanKindLabel({ is_system: false, code: 'custom_0123456789ab', name: 'Leasing' }, t),
    ).toBe('Leasing');
  });

  it('finds the active loan due soonest', () => {
    const loan = (id: string, date: string, status: LoanResponse['status']): LoanResponse =>
      ({ id, next_payment_date: date, status, deleted_at: null }) as LoanResponse;
    expect(
      nextDueLoan([
        loan('a', '2027-01-05', 'active'),
        loan('b', '2026-12-20', 'active'),
        loan('c', '2026-12-01', 'paused'),
      ])?.id,
    ).toBe('b');
    expect(nextDueLoan([])).toBeNull();
  });

  it('links only the system credit_card kind (LN-22)', () => {
    expect(isLinkableKind({ is_system: true, code: 'credit_card' })).toBe(true);
    expect(isLinkableKind({ is_system: true, code: 'mortgage' })).toBe(false);
    // A family kind is never linkable, whatever its code.
    expect(isLinkableKind({ is_system: false, code: 'credit_card' })).toBe(false);
    expect(isLinkableKind(undefined)).toBe(false);
  });

  it('lists free credit cards in the loan currency (LN-22)', () => {
    const card = (id: string, extra: Partial<{ kind: string; currency: string; deleted_at: string | null }> = {}) => ({
      id,
      kind: 'credit_card',
      currency: 'EUR',
      deleted_at: null,
      ...extra,
    });
    const accounts = [
      card('free'),
      card('taken'),
      card('mine'),
      card('mdl', { currency: 'MDL' }),
      card('gone', { deleted_at: '2026-01-01T00:00:00Z' }),
      card('debit', { kind: 'debit_card' }),
    ];
    const loan = (id: string, linked: string | null, deleted: string | null = null) =>
      ({ id, linked_account_id: linked, deleted_at: deleted }) as LoanResponse;
    const loans = [loan('other', 'taken'), loan('self', 'mine'), loan('old', 'free', '2026-02-01T00:00:00Z')];

    expect(linkableCards(accounts, loans, 'EUR').map((a) => a.id)).toEqual(['free']);
    // The loan's own card stays available to itself.
    expect(linkableCards(accounts, loans, 'EUR', 'self').map((a) => a.id)).toEqual(['free', 'mine']);
    expect(accountShortLabel({ name: 'Visa Gold', last_four: '4410' })).toBe('Visa Gold ·4410');
    expect(accountShortLabel({ name: 'Cash', last_four: null })).toBe('Cash');
  });
});
