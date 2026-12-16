import { parseListRecurringLookupResponse, RECURRING_LOOKUP_FREQUENCIES } from './recurring-lookup';
import { InvalidResponseError } from '../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../core/http/utils/response-schema';

function wireRecurring(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'eeeeeeee-0000-4000-8000-000000000001',
    family_id: '11111111-1111-4111-8111-111111111111',
    name: 'Mortgage Property Insurance',
    kind: 'insurance',
    amount: { amount: '150.00', currency: 'USD' },
    monthly_share: { amount: '50.00', currency: 'USD' },
    frequency: 'quarterly',
    next_due_date: '2027-01-01',
    is_active: true,
    linked_loan_id: 'bbbbbbbb-0000-4000-8000-000000000001',
    notes: 'ignored in lookup',
    ...overrides,
  };
}

describe('parseListRecurringLookupResponse', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps linked insurance fields and strips full DTO fields', () => {
    const parsed = parseListRecurringLookupResponse({ items: [wireRecurring()] });
    expect(parsed.items).toEqual([
      {
        id: 'eeeeeeee-0000-4000-8000-000000000001',
        name: 'Mortgage Property Insurance',
        amount: { amount: '150.00', currency: 'USD' },
        monthly_share: { amount: '50.00', currency: 'USD' },
        frequency: 'quarterly',
        next_due_date: '2027-01-01',
        is_active: true,
        linked_loan_id: 'bbbbbbbb-0000-4000-8000-000000000001',
      },
    ]);
  });

  it('keeps unknown frequencies as UnknownWireValue', () => {
    const parsed = parseListRecurringLookupResponse({ items: [wireRecurring({ frequency: 'weekly' })] });
    expect(parsed.items[0].frequency).toBe('weekly');
    expect(knownWireValue(RECURRING_LOOKUP_FREQUENCIES, parsed.items[0].frequency)).toBeNull();
  });

  it('rejects broken responses with InvalidResponseError', () => {
    expect(() =>
      parseListRecurringLookupResponse({ items: [wireRecurring({ monthly_share: null })] }),
    ).toThrow(InvalidResponseError);
  });
});
