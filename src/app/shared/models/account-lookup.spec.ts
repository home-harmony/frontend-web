import { parseListAccountLookupResponse } from './account-lookup';
import { ACCOUNT_KINDS } from './financial';
import { InvalidResponseError } from '../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../core/http/utils/response-schema';

/** One item of `GET /accounts` as the server sends it: every `AccountResponse` field. */
function wireAccount(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'cccccccc-0000-4000-8000-000000000001',
    family_id: '11111111-1111-4111-8111-111111111111',
    owner_member_id: 'm-1',
    name: 'Visa Gold',
    kind: 'credit_card',
    currency: 'MDL',
    opening_balance: { amount: '0.00', currency: 'MDL' },
    current_balance: { amount: '-1200.00', currency: 'MDL' },
    credit_limit: { amount: '20000.00', currency: 'MDL' },
    last_four: '4410',
    bank_name: null,
    color: null,
    included_in_budget: true,
    created_at: '2026-01-05T09:00:00Z',
    deleted_at: null,
    ...overrides,
  };
}

describe('parseListAccountLookupResponse', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('keeps the lookup fields and strips the rest of the account', () => {
    const parsed = parseListAccountLookupResponse({ items: [wireAccount()] });
    expect(parsed.items).toEqual([
      {
        id: 'cccccccc-0000-4000-8000-000000000001',
        owner_member_id: 'm-1',
        name: 'Visa Gold',
        kind: 'credit_card',
        currency: 'MDL',
        last_four: '4410',
        color: null,
        deleted_at: null,
      },
    ]);
  });

  it('keeps an account kind this client does not know, as an unknown value', () => {
    const parsed = parseListAccountLookupResponse({ items: [wireAccount({ kind: 'savings' })] });
    const kind = parsed.items[0].kind;
    expect(kind).toBe('savings');
    expect(knownWireValue(ACCOUNT_KINDS, kind)).toBeNull();
  });

  it('rejects a response whose fields break the contract, and logs why', () => {
    for (const broken of [
      { items: [wireAccount({ name: undefined })] },
      { items: [wireAccount({ last_four: 4410 })] },
      { items: null },
    ]) {
      expect(() => parseListAccountLookupResponse(broken)).toThrow(InvalidResponseError);
    }
    expect(console.error).toHaveBeenCalledWith(
      '[INVALID_RESPONSE] ListAccountLookupResponse',
      expect.any(Array),
    );
  });
});
