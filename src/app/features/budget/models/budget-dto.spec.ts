import {
  BUDGET_STATUSES,
  type BudgetResponse,
  ENVELOPE_KINDS,
  parseBudgetResponse,
} from './budget-dto';
import { InvalidResponseError } from '../../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../../core/http/utils/response-schema';

function wireBudget(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '99999999-0000-4000-8000-000000000001',
    family_id: '11111111-1111-4111-8111-111111111111',
    year_month: '2026-12',
    status: 'draft',
    total_income_expected: { amount: '3000.00', currency: 'USD' },
    envelopes: [
      {
        id: '99999999-0000-4000-8000-000000000002',
        kind: 'committed',
        category_id: 'dddddddd-0000-4000-8000-000000000001',
        limit_amount: { amount: '60.00', currency: 'USD' },
        order_index: 0,
        alert_threshold_percent: 80,
        spent: { amount: '60.00', currency: 'USD' },
        remaining: { amount: '0.00', currency: 'USD' },
        alert_reached: true,
        spent_incomplete: false,
        missing_pairs: [],
      },
    ],
    loan_payments: {
      amount: { amount: '250.00', currency: 'USD' },
      spent: { amount: '0.00', currency: 'USD' },
    },
    total_committed: { amount: '310.00', currency: 'USD' },
    total_discretionary_limit: { amount: '400.00', currency: 'USD' },
    total_spent: { amount: '60.00', currency: 'USD' },
    spent_incomplete: false,
    missing_pairs: [],
    true_disposable_surplus: { amount: '2240.00', currency: 'USD' },
    surplus_missing_pairs: [],
    created_at: '2026-12-15T10:00:00Z',
    created_by: 'm-1',
    approved_at: null,
    approved_by: null,
    ...overrides,
  };
}

describe('budget-dto response schemas', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('parses full BudgetResponse including null TDS and missing pairs', () => {
    const parsed: BudgetResponse = parseBudgetResponse({
      ...wireBudget({
        true_disposable_surplus: null,
        surplus_missing_pairs: ['EUR/USD'],
        spent_incomplete: true,
        missing_pairs: ['MDL/USD'],
      }),
      extra_field: 'ignored',
    });

    expect(parsed.true_disposable_surplus).toBeNull();
    expect(parsed.surplus_missing_pairs).toEqual(['EUR/USD']);
    expect(parsed.spent_incomplete).toBe(true);
    expect(parsed.envelopes[0].alert_reached).toBe(true);
  });

  it('keeps unknown budget status and envelope kind as UnknownWireValue', () => {
    const parsed = parseBudgetResponse(
      wireBudget({
        status: 'closed',
        envelopes: [
          {
            id: '99999999-0000-4000-8000-000000000003',
            kind: 'savings',
            category_id: 'dddddddd-0000-4000-8000-000000000002',
            limit_amount: { amount: '100.00', currency: 'USD' },
            order_index: 1,
            alert_threshold_percent: 80,
            spent: { amount: '0.00', currency: 'USD' },
            remaining: { amount: '100.00', currency: 'USD' },
            alert_reached: false,
            spent_incomplete: false,
            missing_pairs: [],
          },
        ],
      }),
    );

    expect(parsed.status).toBe('closed');
    expect(knownWireValue(BUDGET_STATUSES, parsed.status)).toBeNull();
    expect(parsed.envelopes[0].kind).toBe('savings');
    expect(knownWireValue(ENVELOPE_KINDS, parsed.envelopes[0].kind)).toBeNull();
  });

  it('rejects numeric money fields with InvalidResponseError', () => {
    expect(() =>
      parseBudgetResponse(wireBudget({ total_spent: { amount: 60, currency: 'USD' } })),
    ).toThrow(InvalidResponseError);
  });
});
