import { parseListCategoryLookupResponse } from './category-lookup';
import { CATEGORY_KINDS } from './financial';
import { InvalidResponseError } from '../../core/http/models/invalid-response-error';
import { knownWireValue } from '../../core/http/utils/response-schema';

function wireCategory(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'dddddddd-0000-4000-8000-000000000001',
    family_id: null,
    is_system: true,
    name: 'Subscriptions',
    kind: 'expense',
    icon: 'repeat',
    color: '#2E6F40',
    deleted_at: null,
    future_field: 'ignored',
    ...overrides,
  };
}

describe('parseListCategoryLookupResponse', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps lookup fields and strips unknown keys', () => {
    const parsed = parseListCategoryLookupResponse({ items: [wireCategory()] });
    expect(parsed.items).toEqual([
      {
        id: 'dddddddd-0000-4000-8000-000000000001',
        family_id: null,
        is_system: true,
        name: 'Subscriptions',
        kind: 'expense',
        icon: 'repeat',
        color: '#2E6F40',
        deleted_at: null,
      },
    ]);
  });

  it('accepts an unknown category kind as UnknownWireValue', () => {
    const parsed = parseListCategoryLookupResponse({ items: [wireCategory({ kind: 'investment' })] });
    expect(parsed.items[0].kind).toBe('investment');
    expect(knownWireValue(CATEGORY_KINDS, parsed.items[0].kind)).toBeNull();
  });

  it('rejects malformed payloads with InvalidResponseError', () => {
    expect(() =>
      parseListCategoryLookupResponse({ items: [wireCategory({ is_system: 'yes' })] }),
    ).toThrow(InvalidResponseError);
  });
});
