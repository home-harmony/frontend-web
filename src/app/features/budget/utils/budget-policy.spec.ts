import type { UnknownWireValue } from '../../../core/http/utils/response-schema';
import type { BudgetEnvelopeResponse, BudgetResponse } from '../models/budget-dto';
import {
  budgetMissingFxPairs,
  budgetStatusLabelKey,
  envelopeKindLabelKey,
  formatYearMonth,
  isOverBudget,
  isValidNonNegativeDecimal,
  parseAlertThreshold,
  shiftYearMonth,
  sortEnvelopes,
  spentPercentCapped,
} from './budget-policy';

function makeEnvelope(
  id: string,
  orderIndex: number,
  kind: BudgetEnvelopeResponse['kind'] = 'discretionary',
): BudgetEnvelopeResponse {
  return {
    id,
    kind,
    category_id: `cat-${id}`,
    limit_amount: { amount: '1000.00', currency: 'MDL' },
    order_index: orderIndex,
    alert_threshold_percent: 80,
    spent: { amount: '200.00', currency: 'MDL' },
    remaining: { amount: '800.00', currency: 'MDL' },
    alert_reached: false,
    spent_incomplete: false,
    missing_pairs: [],
  };
}

describe('budget-policy', () => {
  it('shifts months across year boundaries and formats YYYY-MM', () => {
    expect(formatYearMonth(shiftYearMonth({ year: 2026, month: 1 }, -1))).toBe('2025-12');
    expect(formatYearMonth(shiftYearMonth({ year: 2026, month: 12 }, 1))).toBe('2027-01');
    expect(formatYearMonth({ year: 2026, month: 5 })).toBe('2026-05');
  });

  it('computes spentPercentCapped with bigint precision and zero float math', () => {
    expect(spentPercentCapped('0.00', '1000.00')).toBe(0);
    expect(spentPercentCapped('500.00', '1000.00')).toBe(50);
    expect(spentPercentCapped('1000.00', '1000.00')).toBe(100);
    expect(spentPercentCapped('1250.50', '1000.00')).toBe(100);
    expect(spentPercentCapped('10.00', '0.00')).toBe(100);
    expect(spentPercentCapped('0.00', '0.00')).toBe(0);
  });

  it('validates non-negative decimals, alert thresholds, and over-budget signs', () => {
    expect(isValidNonNegativeDecimal('0')).toBe(true);
    expect(isValidNonNegativeDecimal('25000.50')).toBe(true);
    expect(isValidNonNegativeDecimal('-10')).toBe(false);
    expect(isValidNonNegativeDecimal('12.34567')).toBe(false);

    expect(parseAlertThreshold('1')).toBe(1);
    expect(parseAlertThreshold('80')).toBe(80);
    expect(parseAlertThreshold('100')).toBe(100);
    expect(parseAlertThreshold('0')).toBeNull();
    expect(parseAlertThreshold('101')).toBeNull();

    expect(isOverBudget('-15.20')).toBe(true);
    expect(isOverBudget('0.00')).toBe(false);
    expect(isOverBudget('100.00')).toBe(false);
  });

  it('sorts envelopes by order_index, merges missing FX pairs, and falls back unknown enums', () => {
    const unknown = 'future_value' as UnknownWireValue;
    expect(budgetStatusLabelKey('draft')).toBe('budget.status.draft');
    expect(budgetStatusLabelKey(unknown)).toBe('common.unknownValue');
    expect(envelopeKindLabelKey('committed')).toBe('budget.kind.committed');
    expect(envelopeKindLabelKey(unknown)).toBe('common.unknownValue');

    const sorted = sortEnvelopes([makeEnvelope('b', 3), makeEnvelope('a', 1), makeEnvelope('c', 2)]);
    expect(sorted.map((e) => e.id)).toEqual(['a', 'c', 'b']);

    const mockBudget: BudgetResponse = {
      id: 'b-1',
      family_id: 'f-1',
      year_month: '2026-12',
      status: 'draft',
      total_income_expected: { amount: '20000.00', currency: 'MDL' },
      envelopes: [],
      loan_payments: { amount: { amount: '1000.00', currency: 'MDL' }, spent: { amount: '0.00', currency: 'MDL' } },
      total_committed: { amount: '1000.00', currency: 'MDL' },
      total_discretionary_limit: { amount: '5000.00', currency: 'MDL' },
      total_spent: { amount: '0.00', currency: 'MDL' },
      spent_incomplete: true,
      missing_pairs: ['EUR/MDL', 'USD/MDL'],
      true_disposable_surplus: null,
      surplus_missing_pairs: ['USD/MDL', 'GBP/MDL'],
      created_at: '2026-12-01T00:00:00Z',
      created_by: 'm-1',
      approved_at: null,
      approved_by: null,
    };
    expect(budgetMissingFxPairs(mockBudget)).toEqual(['EUR/MDL', 'GBP/MDL', 'USD/MDL']);
  });
});
