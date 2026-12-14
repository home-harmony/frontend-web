import * as z from 'zod/mini';
import { resolveProblemErrorKey } from '../../errors/utils/problem-details';
import { InvalidResponseError } from '../models/invalid-response-error';
import { extensibleEnum, knownWireValue, responseParser } from './response-schema';

const COLORS = ['red', 'green'] as const;

const ThingSchema = z.object({
  id: z.string(),
  color: extensibleEnum(COLORS),
  note: z.nullable(z.string()),
});

const parseThing = responseParser(ThingSchema, 'ThingResponse');

describe('responseParser', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns the parsed body and strips keys the client does not know (z.object, not strictObject)', () => {
    const parsed = parseThing({ id: 't-1', color: 'red', note: null, added_later: 42 });

    expect(parsed).toEqual({ id: 't-1', color: 'red', note: null });
    expect('added_later' in parsed).toBe(false);
  });

  it('keeps an enum value the client does not know instead of failing the response', () => {
    const parsed = parseThing({ id: 't-1', color: 'blue', note: 'new server value' });

    expect(parsed.color).toBe('blue');
    expect(knownWireValue(COLORS, parsed.color)).toBeNull();
    expect(
      knownWireValue(COLORS, parseThing({ id: 't-2', color: 'green', note: null }).color),
    ).toBe('green');
  });

  it('throws InvalidResponseError and logs the issues when the body does not match', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    let thrown: unknown;
    try {
      parseThing({ id: 7, color: 'red' });
    } catch (err: unknown) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(InvalidResponseError);
    expect((thrown as InvalidResponseError).code).toBe('INVALID_RESPONSE');
    expect((thrown as InvalidResponseError).schemaName).toBe('ThingResponse');
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[0]).toBe('[INVALID_RESPONSE] ThingResponse');
    expect(resolveProblemErrorKey(thrown)).toBe('errors.INVALID_RESPONSE');
  });

  it('rejects a non-string enum value: tolerance covers new values, not wrong types', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => parseThing({ id: 't-1', color: 3, note: null })).toThrow(InvalidResponseError);
  });
});
