import {
  PAYMENT_FREQUENCIES,
  parseListRecurringPaymentsResponse,
  parseRecurringPaymentRecordPage,
  parseRecurringPaymentRecordResponse,
  parseRecurringPaymentResponse,
  RECURRING_KINDS,
  type RecurringPaymentRecordResponse,
  type RecurringPaymentResponse,
} from './recurring-dto';
import { InvalidResponseError } from '../../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../../core/http/utils/response-schema';

function wireItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'eeeeeeee-0000-4000-8000-000000000001',
    family_id: '11111111-1111-4111-8111-111111111111',
    name: 'Property Insurance',
    kind: 'insurance',
    amount: { amount: '150.00', currency: 'USD' },
    is_variable_amount: false,
    frequency: 'quarterly',
    frequency_config: { due_day: 'last', anchor_month: 1 },
    next_due_date: '2027-01-31',
    monthly_share: { amount: '50.00', currency: 'USD' },
    payment_account_id: 'cccccccc-0000-4000-8000-000000000001',
    category_id: 'dddddddd-0000-4000-8000-000000000001',
    linked_loan_id: 'bbbbbbbb-0000-4000-8000-000000000001',
    is_active: true,
    notes: 'Annual policy billed quarterly',
    created_at: '2026-12-14T10:00:00Z',
    deleted_at: null,
    ...overrides,
  };
}

function wireRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '019b0000-0000-7000-8000-000000000010',
    recurring_payment_id: 'eeeeeeee-0000-4000-8000-000000000001',
    actual_amount: { amount: '150.00', currency: 'USD' },
    paid_date: '2026-12-14',
    payment_account_id: 'cccccccc-0000-4000-8000-000000000001',
    category_id: 'dddddddd-0000-4000-8000-000000000001',
    recorded_by: 'm-1',
    prev_next_due_date: '2026-10-31',
    ledger_status: 'ledgerized',
    linked_transaction_id: '019b0000-0000-7000-8000-000000000011',
    reversed_at: null,
    reversed_by: null,
    reversal_transaction_id: null,
    idempotency_key: 'ffffffff-0000-4000-8000-000000000001',
    created_at: '2026-12-14T10:05:00Z',
    ...overrides,
  };
}

describe('recurring-dto response schemas', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('parses recurring items across last-day, numeric due_day, and irregular null schedules', () => {
    const quarterly: RecurringPaymentResponse = parseRecurringPaymentResponse({
      ...wireItem(),
      future_field: 'stripped',
    });
    expect(quarterly.frequency_config).toEqual({ due_day: 'last', anchor_month: 1 });

    const monthly = parseRecurringPaymentResponse(
      wireItem({ frequency: 'monthly', frequency_config: { due_day: 15 }, linked_loan_id: null }),
    );
    expect(monthly.frequency_config).toEqual({ due_day: 15 });

    const irregular = parseRecurringPaymentResponse(
      wireItem({
        frequency: 'irregular',
        frequency_config: null,
        next_due_date: null,
        monthly_share: { amount: '0.00', currency: 'USD' },
      }),
    );
    expect(irregular.frequency_config).toBeNull();
    expect(irregular.next_due_date).toBeNull();
  });

  it('keeps unknown recurring kinds and frequencies as UnknownWireValue', () => {
    const list = parseListRecurringPaymentsResponse({
      items: [wireItem({ kind: 'tax', frequency: 'biweekly' })],
    });
    expect(list.items[0].kind).toBe('tax');
    expect(knownWireValue(RECURRING_KINDS, list.items[0].kind)).toBeNull();
    expect(list.items[0].frequency).toBe('biweekly');
    expect(knownWireValue(PAYMENT_FREQUENCIES, list.items[0].frequency)).toBeNull();
  });

  it('parses recurring records and cursor pages', () => {
    const record: RecurringPaymentRecordResponse = parseRecurringPaymentRecordResponse(wireRecord());
    expect(record.ledger_status).toBe('ledgerized');

    const page = parseRecurringPaymentRecordPage({
      items: [wireRecord()],
      next_cursor: null,
      has_more: false,
    });
    expect(page.items).toHaveLength(1);
    expect(() => parseRecurringPaymentRecordPage({ items: [] })).toThrow(InvalidResponseError);
  });

  it('rejects numeric money fields with InvalidResponseError', () => {
    expect(() =>
      parseRecurringPaymentResponse(wireItem({ amount: { amount: 150, currency: 'USD' } })),
    ).toThrow(InvalidResponseError);
  });
});
