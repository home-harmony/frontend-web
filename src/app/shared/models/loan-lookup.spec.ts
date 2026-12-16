import { LOAN_LOOKUP_STATUSES, parseListLoanLookupResponse } from './loan-lookup';
import { InvalidResponseError } from '../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../core/http/utils/response-schema';

function wireLoan(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'bbbbbbbb-0000-4000-8000-000000000001',
    family_id: '11111111-1111-4111-8111-111111111111',
    name: 'Home Mortgage',
    lender: 'MAIB',
    loan_kind_id: 'aaaaaaaa-0000-4000-8000-000000000001',
    loan_kind_name: 'Mortgage',
    principal: { amount: '500000.00', currency: 'MDL' },
    current_balance: { amount: '412300.00', currency: 'MDL' },
    status: 'active',
    linked_insurance_count: 1,
    deleted_at: null,
    ...overrides,
  };
}

describe('parseListLoanLookupResponse', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps lookup fields and strips extra LoanResponse fields', () => {
    const parsed = parseListLoanLookupResponse({ items: [wireLoan()] });
    expect(parsed.items).toEqual([
      {
        id: 'bbbbbbbb-0000-4000-8000-000000000001',
        name: 'Home Mortgage',
        lender: 'MAIB',
        loan_kind_name: 'Mortgage',
        current_balance: { amount: '412300.00', currency: 'MDL' },
        status: 'active',
        deleted_at: null,
      },
    ]);
  });

  it('accepts an unknown loan status as UnknownWireValue', () => {
    const parsed = parseListLoanLookupResponse({ items: [wireLoan({ status: 'defaulted' })] });
    expect(parsed.items[0].status).toBe('defaulted');
    expect(knownWireValue(LOAN_LOOKUP_STATUSES, parsed.items[0].status)).toBeNull();
  });

  it('rejects numeric money amounts', () => {
    expect(() =>
      parseListLoanLookupResponse({
        items: [wireLoan({ current_balance: { amount: 412300, currency: 'MDL' } })],
      }),
    ).toThrow(InvalidResponseError);
  });
});
